"""Offline Weiyi plan checker and opt-in hardware adapter for a WYS8U and synchronized FLEX."""
import argparse
import ast
import hashlib
import json
import math
import re
from pathlib import Path

# Example for offline work only. A live process must use the local wrapper.
SLOTS = (1, 3)
DAC_CHANNELS = (*range(4), *range(8, 40))


def valid_slots(slots):
    require(isinstance(slots, (list, tuple)) and 1 <= len(slots) <= 12 and
            all(type(x) is int and 1 <= x <= 12 for x in slots) and
            len(set(slots)) == len(slots), "Expected distinct RWG slots from 1 to 12")
    return tuple(slots)


def rack_profile(path):
    """Inspect literals only. Scanning must never import or initialize wys."""
    raw = path.read_bytes()
    tree = ast.parse(raw.decode("utf-8-sig"))
    slots = usb = serial = layout = None
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "rwgs"
                                                for t in node.targets):
            slots = valid_slots(ast.literal_eval(node.value))
        if not isinstance(node, (ast.Assign, ast.Expr)):
            continue
        for call in ast.walk(node.value):
            if not isinstance(call, ast.Call):
                continue
            name = ast.unparse(call.func)
            if name == "ft601_intf":
                usb = ast.literal_eval(call.args[0])
            if name == "uart_intf":
                serial = ast.literal_eval(call.args[0])
                require(ast.literal_eval(call.args[1]) == 10_000_000, "Unsupported UART speed")
            if name == "flex.config":
                layout = [ast.literal_eval(a) for a in call.args]
    require(slots and isinstance(usb, str) and usb and isinstance(serial, str) and serial,
            "Missing literal rwgs, FT601 or UART configuration in wys.py")
    require(layout == [8, 3, 1, 9], "Unsupported FLEX pin layout. Review wys.py before use.")
    return dict(slots=list(slots), usb=usb, serial=serial, layout=layout,
                revision=hashlib.sha256(raw).hexdigest())


def require(condition, message):
    if not condition:
        raise ValueError(message)


def constant(values, key):
    a, b, shape = values[key]
    require(shape == "Hold" and a == b and type(a) in (int, float)
            and math.isfinite(a), f"{key} requires a finite Hold value")
    return a


def translate(plan, limits, slots=SLOTS):
    """Validate every frame before touching any interface."""
    slots = valid_slots(slots)
    lanes = {}
    stages = []
    elapsed = 0
    ports = None
    for frame in plan["frames"]:
        dt = frame["end"] - elapsed
        require(frame["start"] == elapsed and type(dt) is int and 500 <= dt <= 8_000_000,
                "Expected contiguous frames of 500 us to 8 s")
        elapsed += dt
        seen = set()
        ttl, dac = [], {}
        cards = {s: dict(sbg={}, dio=[]) for s in slots}
        for row in frame["out"]:
            port, kind, v = row["port"], row["type"], row["values"]
            require(not row["override"], "Release simulation overrides before export")
            require(port != "main:0", "Main TTL 0 is reserved for FLEX sync")
            require(kind != "DDS", "DDS routing and external module initialization are unverified")
            require(port in limits and port not in seen, f"Unapproved or duplicate port {port}")
            seen.add(port)
            limit = limits[port]
            if kind == "Digital" and re.fullmatch(r"(main:[1-7]|dio:(?:[1-9]|1[0-2]):[0-3])", port):
                bit = int(port.split(":")[-1])
                require(limit is True and type(v["TTL"]) is int and v["TTL"] in (0, 1), port)
                target = ttl
                if port.startswith("dio:"):
                    slot = int(port.split(":")[1])
                    require(slot in cards, f"Unconfigured MARK port {port}")
                    target = cards[slot]["dio"]
                if v["TTL"]:
                    target.append(bit)
            elif kind == "Analog" and re.fullmatch(r"flex:(?:[0-3]|[89]|[1-3][0-9])", port):
                volts = constant(v, "V")
                require(-10 <= limit[0] <= min(volts, 0) and max(volts, 0) <= limit[1] <= 10, port)
                dac[int(port[5:])] = volts
            elif kind == "RWG" and re.fullmatch(r"rwg:(?:[1-9]|1[0-2]):[0-3]", port):
                slot, ch = map(int, port.split(":")[1:])
                require(slot in cards, f"Unconfigured RWG slot {slot}")
                mhz = constant(v, "MHz")
                amp = constant(v, "Amplitude")
                phase = constant(v, "Phase °")
                allowed = limit["MHz"]
                require(0 < mhz and (mhz in allowed if isinstance(allowed, list) else mhz == allowed)
                        and 0 <= amp <= limit["max_amp"] <= 1,
                        f"Check approved frequency and amplitude for {port} ({mhz} MHz, {amp} FS)")
                base = row.get("hopCarrier", mhz)
                require(type(base) in (float, int) and math.isfinite(base) and base > 0 and
                        (base in allowed if isinstance(allowed, list) else base == allowed),
                        f"Unapproved carrier on {port}")
                require("hopCarrier" not in row or "tones" not in row, "Conflicting RF modes")
                require(lanes.get((slot, ch), base) == base, "Use a fixed carrier for frequency hops")
                lanes[slot, ch] = base
                tones = row.get("tones", [[0, amp, phase]])
                require(1 <= len(tones) <= min(32, limit.get("max_tones", 1)), f"Tone count blocked on {port}")
                require(tones[0] == [0, amp, phase], "Tone bank carrier mismatch")
                require(len({t[0] for t in tones}) == len(tones), "Repeated tone")
                entries = {}
                for i, (offset, level, degrees) in enumerate(tones):
                    require(all(type(n) in (int, float) and math.isfinite(n) for n in
                                (offset, level, degrees)), "Invalid tone value")
                    frequency = mhz + offset
                    if "hopCarrier" in row:
                        offset = mhz - base
                    require(0 < frequency and level >= 0 and abs(offset) <= limit.get("max_offset_MHz", 0)
                            and (frequency in allowed if isinstance(allowed, list) else frequency == allowed),
                            f"Unapproved tone on {port}")
                    require(abs(offset) < 125, "Sideband exceeds the signed tuning range")
                    entries[i] = (offset, level, (degrees % 360)/360)
                total_amp = sum(t[1] for t in tones)
                require(total_amp <= limit["max_amp"], f"Combined amplitude exceeds limit on {port}")
                if total_amp:
                    for i in range(32):
                        cards[slot]["sbg"][32*ch+i] = entries.get(i, (0., 0., 0.))
            else:
                raise ValueError(f"Unsupported {kind} or address {port}")
        require(seen and (ports is None or seen == ports), "Port list changed or empty")
        ports = seen
        stages.append((dt, ttl, dac, cards))
    require(stages and 0 < elapsed == plan["total"] <= 20_000_000, "Invalid total or over 20 s")
    idle = (500, [], {k: 0.0 for k in dac}, {s: dict(sbg={}, dio=[]) for s in slots})
    return lanes, [idle, *stages, idle]


def tables(stages, table):
    seq = [table("", "seq_init")]
    previous = {slot: {} for slot in stages[0][-1]}
    for dt, ttl, dac, cards in stages:
        seq.extend([table("main", "main_play", dt, ttl=ttl),
                    table("flex", "dac_play", dt, dac=dac)])
        for i, slot in enumerate(cards):
            # rwg_play selects an RF port via rf even without new SBG writes.
            # Keep carrier update and sideband phase reload disabled.
            current = cards[slot]["sbg"]
            writes = {}
            for k, tone in current.items():
                old = previous[slot].get(k)
                if old == tone:
                    continue
                freq, amp, phase = tone
                if old and old[0] == freq and old[2] == phase:
                    writes[k] = (None, amp, None)
                elif old and old[2] == phase:
                    writes[k] = (freq, amp, None, False)
                else:
                    writes[k] = (*tone, False)
            seq.append(table(f"rwg{i}", "rwg_play", dt, sbg=writes,
                             rf=sorted({k//32 for k in current}), org=[], dio=cards[slot]["dio"]))
            previous[slot] = current
    return seq


def assemble_offline(stages):
    """Compile main and RWG stage bodies only, without importing wys or opening devices."""
    from oasm.weiyi import asm, setup, main, rwg, table

    counts = {}
    for row in tables(stages, table):
        if row[0] in ("", "flex"):
            continue
        with asm as code:
            if row[0] == "main":
                setup(main.C_MAIN)
                main.main_play(row[2], **vars(row))
            else:
                setup(rwg.C_RWG)
                rwg.rwg_play(row[2], **vars(row))
            counts[row[0]] = counts.get(row[0], 0) + len(code)
    return counts


def execute(lanes, stages, serial, profile):
    import wys
    from oasm.weiyi import flex, rf, run_cfg, table, uart_intf

    wys.flex_run = run_cfg(uart_intf(serial, 10_000_000), [0], core=flex.core)
    cards = stages[0][-1]
    require(Path(wys.__file__).resolve() == Path(__file__).with_name("wys.py").resolve(),
            "Expected the reviewed local wys.py")
    require(list(wys.rwgs) == list(cards) == profile["slots"] and
            wys.intf_usb.sn == profile["usb"], "Runtime rack differs from the reviewed profile")
    wys.asm.cfg = wys.main_run = run_cfg(wys.intf_usb, wys.rwgs + [0])
    wys.main_run.tout = 30.0
    for i, slot in enumerate(cards):
        for ch in range(4):
            name = f"rf_slot{slot}" + (f"_ch{ch}" if ch else "")
            setattr(rf, name, rf(card=f"rwg{i}", channel=ch, carrier=lanes.get((slot, ch), 100)))
    seq = tables(stages, table)
    wys.wys_init()
    wys.seq_run(*seq)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("plan", type=Path)
    parser.add_argument("limits", type=Path)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--execute", action="store_true")
    action.add_argument("--assemble", action="store_true", help="Offline main/RWG assembly check")
    parser.add_argument("--serial")
    parser.add_argument("--profile", type=Path, help="Expected local wrapper configuration")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--retain", action="store_true")
    mode.add_argument("--idle", action="store_true")
    args = parser.parse_args()
    plan = json.loads(args.plan.read_text(encoding="utf8"))
    wrapper = Path(__file__).with_name("wys.py")
    profile = rack_profile(wrapper) if wrapper.is_file() else None
    if args.profile:
        require(profile == json.loads(args.profile.read_text(encoding="utf8")), "Rack changed since scan")
    if args.execute:
        require(profile is not None, "Install a reviewed local wys.py before execution")
    lanes, stages = translate(plan, json.loads(args.limits.read_text(encoding="utf8")),
                              profile["slots"] if profile else SLOTS)
    if args.retain:
        require(len(stages) == 3 and plan["frames"][0].get("step") == "endpoint",
                "Retention requires one constant endpoint")
        stages = stages[:-1]
    if args.idle:
        stages = stages[-1:]
    print("Carriers (slot, channel) in MHz", lanes)
    for dt, ttl, dac, cards in stages:
        print(dt, "us", "main", ttl, "FLEX", dac,
              {s: (c["dio"], {i: t for i, t in c["sbg"].items() if t[1]}) for s,c in cards.items()})
    if args.assemble:
        print("Main/RWG stage assembly lengths (excluding init and FLEX):", assemble_offline(stages))
    if args.execute:
        execute(lanes, stages, args.serial or profile["serial"], profile)
        print("Sequence returned. Check physical outputs.")
    else:
        print("Offline check only.")
