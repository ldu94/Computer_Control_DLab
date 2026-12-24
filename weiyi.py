"""Offline Weiyi plan checker and opt-in hardware adapter for two RWGs."""
import argparse
import json
import math
import re
from pathlib import Path

SLOTS = (1, 3)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def constant(values, key):
    a, b, shape = values[key]
    require(shape == "Hold" and a == b and type(a) in (int, float)
            and math.isfinite(a), f"{key} requires a finite Hold value")
    return a


def translate(plan, limits):
    """Validate every frame before touching any interface."""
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
        cards = {s: dict(sbg={}, dio=[]) for s in SLOTS}
        for row in frame["out"]:
            port, kind, v = row["port"], row["type"], row["values"]
            require(not row["override"], "Release simulation overrides before export")
            require(port in limits and port not in seen, f"Unapproved or duplicate port {port}")
            seen.add(port)
            limit = limits[port]
            if kind == "Digital" and re.fullmatch(r"(main|dio:[13]):([0-9]|1[0-5])", port):
                bit = int(port.split(":")[-1])
                require(limit is True and type(v["TTL"]) is int and v["TTL"] in (0, 1), port)
                if v["TTL"]:
                    (ttl if port.startswith("main") else cards[int(port[4])]["dio"]).append(bit)
            elif kind == "Analog" and port in ("flex:0", "flex:8"):
                volts = constant(v, "V")
                require(limit[0] <= min(volts, 0) and max(volts, 0) <= limit[1], port)
                dac[int(port[5:])] = volts
            elif kind == "RWG" and re.fullmatch("rwg:[13]:[0-3]", port):
                slot, ch = map(int, port.split(":")[1:])
                mhz = constant(v, "MHz")
                amp = constant(v, "Amplitude")
                phase = constant(v, "Phase °")
                allowed = limit["MHz"]
                require(0 < mhz and (mhz in allowed if isinstance(allowed, list) else mhz == allowed)
                        and 0 <= amp <= limit["max_amp"] <= 1, port)
                require(lanes.get((slot, ch), mhz) == mhz, "Carrier changes require separate iterations")
                lanes[slot, ch] = mhz
                if amp:
                    for i in range(32):
                        cards[slot]["sbg"][32*ch+i] = (0., amp if not i else 0., (phase % 360)/360)
            else:
                raise ValueError(f"Unsupported {kind} or address {port}")
        require(seen and (ports is None or seen == ports), "Port list changed or empty")
        ports = seen
        stages.append((dt, ttl, dac, cards))
    require(stages and 0 < elapsed == plan["total"] <= 20_000_000, "Invalid total or over 20 s")
    idle = (500, [], {k: 0.0 for k in dac}, {s: dict(sbg={}, dio=[]) for s in SLOTS})
    return lanes, [idle, *stages, idle]


def tables(stages, table):
    seq = [table("", "seq_init")]
    for dt, ttl, dac, cards in stages:
        seq.extend([table("main", "main_play", dt, ttl=ttl),
                    table("flex", "dac_play", dt, dac=dac)])
        for i, slot in enumerate(SLOTS):
            seq.append(table(f"rwg{i}", "rwg_play", dt, **cards[slot]))
    return seq


def execute(lanes, stages, serial):
    import wys
    from oasm.weiyi import flex, rf, run_cfg, table, uart_intf

    wys.flex_run = run_cfg(uart_intf(serial, 10_000_000), [0], core=flex.core)
    wys.rwgs = list(SLOTS)
    wys.asm.cfg = wys.main_run = run_cfg(wys.intf_usb, wys.rwgs + [0])
    wys.main_run.tout = 30.0
    for i, slot in enumerate(SLOTS):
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
    parser.add_argument("--execute", action="store_true")
    parser.add_argument("--serial", default="COM6")
    args = parser.parse_args()
    lanes, stages = translate(*(json.loads(path.read_text(encoding="utf8"))
                                for path in (args.plan, args.limits)))
    print("Carriers (slot, channel) in MHz", lanes)
    for dt, ttl, dac, cards in stages:
        print(dt, "us", "main", ttl, "FLEX", dac,
              {s: (c["dio"], {i: t for i, t in c["sbg"].items() if t[1]}) for s,c in cards.items()})
    if args.execute:
        execute(lanes, stages, args.serial)
        print("Sequence returned. Check physical outputs.")
    else:
        print("Offline check only.")
