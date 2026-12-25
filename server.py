"""Loopback-only Goreblaster control service. No hardware imports in simulation."""
import argparse
from datetime import datetime, timezone
import glob
import importlib.util
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from itertools import repeat
import json
import mimetypes
from pathlib import Path
import secrets
import subprocess
import sys
import threading
import time
import webbrowser

from weiyi import translate, require, SLOTS, DAC_CHANNELS, rack_profile, assemble_offline

ROOT = Path(__file__).resolve().parent
LOG = ROOT / "runs"
STATIC = {"index.html", "app.js", "engine.js", "i18n.js", "control.js", "rack.js", "style.css"}
lock = threading.RLock()
job = {"state": "Idle", "busy": False}
session = None
live = False
token = secrets.token_hex(24)


def now():
    return datetime.now(timezone.utc).isoformat()


def installed(name):
    try:
        return importlib.util.find_spec(name) is not None
    except (ImportError, ValueError):
        return False


def local_rack():
    path = ROOT / "wys.py"
    return rack_profile(path) if path.is_file() else None


def inventory():
    ports, usb, notes, cards = [], [], [], []
    try:
        from serial.tools import list_ports
        ports = [dict(device=x.device, description=x.description, serial=x.serial_number)
                 for x in list_ports.comports()]
    except ImportError:
        notes.append("Install pyserial for full serial identification.")
        ports = [dict(device=x, description="Serial") for pat in
                 ("/dev/cu.*", "/dev/ttyUSB*", "/dev/ttyACM*") for x in glob.glob(pat)]
    try:
        if sys.platform == "win32":
            if not ports:
                from winreg import OpenKey, EnumValue, HKEY_LOCAL_MACHINE
                with OpenKey(HKEY_LOCAL_MACHINE, r"HARDWARE\DEVICEMAP\SERIALCOMM") as key:
                    for i in range(1024):
                        try:
                            name, port, _ = EnumValue(key, i)
                        except OSError:
                            break
                        ports.append(dict(device=port, description=name))
            ps = ("Get-CimInstance Win32_PnPEntity | Where-Object {$_.PNPDeviceID -like 'USB*'} "
                  "| ForEach-Object { $_.Name + ' | ' + $_.PNPDeviceID }")
            usb = subprocess.check_output(["powershell", "-NoProfile", "-Command", ps],
                                          timeout=10, text=True, errors="replace").splitlines()
        elif sys.platform == "darwin":
            lines = subprocess.check_output(["ioreg", "-p", "IOUSB", "-w", "0"],
                                            text=True, timeout=6).splitlines()
            usb = [x.split("+-o ")[-1].split("  <")[0] for x in lines if "+-o " in x and "Root " not in x]
        else:
            for path in Path("/sys/bus/usb/devices").glob("*/product"):
                usb.append(path.read_text().strip())
    except (OSError, subprocess.SubprocessError) as e:
        notes.append(str(e))
    try:
        rack = local_rack()
    except Exception as exc:
        rack = None
        notes.append(f"Invalid local rack configuration: {exc}")
    if (ROOT / "rack_probe.py").is_file():
        try:
            result = subprocess.check_output([sys.executable, str(ROOT / "rack_probe.py")],
                                             text=True, timeout=10)
            rows = json.loads(result)
            require(isinstance(rows, list) and all(isinstance(r, dict) and "model" in r
                    and "slot" in r and isinstance(r.get("ports", []), list) for r in rows),
                    "Invalid rack probe output")
            cards = rows
        except Exception as e:
            notes.append(f"Rack scan failed: {e}")
    else:
        notes.append("No vendor probe. Slot assignments are unverified.")
    limits = {}
    if (ROOT / "limits.json").exists():
        limits = json.loads((ROOT / "limits.json").read_text(encoding="utf8"))
        require(isinstance(limits, dict), "Invalid limits file")
    drivers = {name: installed(name) for name in ("wys", "oasm.weiyi", "serial", "PyD3XX")}
    return dict(ports=ports, usb=usb, cards=cards, notes=notes, limits=limits, drivers=drivers,
                slots=rack["slots"] if rack else SLOTS, rack=rack, dac=DAC_CHANNELS, live=live)


def record(folder, **entry):
    with (folder / "events.jsonl").open("a", encoding="utf8") as stream:
        print(json.dumps(dict(time=now(), **entry)), file=stream)


def worker(folder, plans, hardware, serial, gap, loop, retain):
    global session
    def gate(seconds=0, frames=None):
        remaining = seconds
        while True:
            with lock:
                if job["abort"]:
                    return False
                if not job["pause"]:
                    if remaining <= 0:
                        return True
                    if frames:
                        elapsed = (seconds - remaining)*1e6
                        job["step"] = next((f.get("step") for f in frames if f["end"]>elapsed), None)
                        job["fraction"] = elapsed/(seconds*1e6)
                paused = job["pause"]
            start = time.monotonic()
            time.sleep(.025 if paused else min(.025, remaining))
            if not paused:
                remaining -= time.monotonic() - start

    result = "Completed"
    try:
        for n, plan in enumerate(repeat(plans[0]) if loop else plans):
            if not gate(gap if n else 0):
                result = "Aborted"
                break
            entry = dict(shot=n+1, iteration=plan["index"], values=plan["variables"],
                         duration_us=plan["total"])
            while True:
                with lock:
                    if job["abort"]:
                        result = "Aborted"
                        break
                    if not job["pause"]:
                        # Include short shots that start and finish between status polls.
                        recent = job["recent"][-31:] + [dict(entry, time=now())]
                        job.update(**entry, recent=recent, fraction=0, tick=time.monotonic())
                        break
                time.sleep(.025)
            if result == "Aborted":
                break
            if not loop or not n:
                record(folder, event="Started", **entry)
            if retain:
                # Program once, then wait without replay, reinitialization or periodic gaps.
                args = [sys.executable, str(ROOT / "weiyi.py"), str(folder / "0.json"),
                        str(folder / "limits.json"), "--profile", str(folder / "rack.json"),
                        "--serial", serial, "--execute"]
                with (folder / "driver.log").open("ab") as stream:
                    try:
                        if hardware:
                            subprocess.run(args+["--retain"], check=True, stdout=stream, stderr=stream)
                        with lock:
                            if not job["abort"]:
                                job.update(state="Holding", step="endpoint")
                        while True:
                            with lock:
                                if job["abort"]:
                                    break
                            time.sleep(.05)
                    finally:
                        if hardware:
                            with lock:
                                job.update(state="Requesting idle")
                            subprocess.run(args+["--idle"], check=True, stdout=stream, stderr=stream)
                result = "Idle requested · verify outputs" if hardware else "Stopped"
                break
            elif hardware:
                # Each process releases vendor handles and global definitions on exit.
                with (folder / "driver.log").open("ab") as stream:
                    subprocess.run([sys.executable, str(ROOT / "weiyi.py"), str(folder / f"{n}.json"),
                                    str(folder / "limits.json"), "--profile", str(folder / "rack.json"),
                                    "--serial", serial, "--execute"],
                                   check=True, stdout=stream, stderr=stream)
            elif not gate(plan["total"]/1e6, plan["frames"]):
                result = "Aborted"
                break
            if not loop:
                record(folder, event="Returned" if hardware else "Simulated", **entry)
            with lock:
                job.update(done=n+1, step=None, fraction=0,
                           elapsed_us=elapsed_us() if hardware else plan["total"])
                job.pop("tick", None)
    except Exception as e:
        result = f"Failed: {e}. Inspect driver.log and verify outputs."
    finally:
        with lock:
            if job["abort"] and result == "Completed":
                result = "Aborted"
            if "tick" in job:
                job.update(elapsed_us=elapsed_us())
                job.pop("tick")
            job.update(state=result, busy=False)
            if hardware:
                session = None
            record(folder, event=result, shot=job["done"])


def elapsed_us():
    if "tick" not in job:
        return job.get("elapsed_us", 0)
    if job["hardware"] or job["retain"]:
        return round((time.monotonic()-job["tick"])*1e6)
    return round(job["fraction"]*job["duration_us"])


def status():
    result = dict(job, elapsed_us=elapsed_us(), timing="tick" in job)
    result.pop("tick", None)
    return result


def submit(data):
    global job
    plans = data["plans"]
    hardware = data.get("hardware") is True
    loop = data.get("loop") is True
    retain = data.get("retain") is True
    if retain:
        require(not loop and len(plans) == 1 and len(plans[0]["frames"]) == 1 and
                plans[0]["frames"][0].get("step") == "endpoint", "Hold requires one endpoint")
    require(not loop or (not hardware and len(plans) == 1), "Only one simulated iteration can loop")
    gap = float(data.get("gap", 0))/1000
    require(0 <= gap <= 3600 and 0 < len(plans) <= 10000, "Invalid queue or delay")
    serial = None
    require(isinstance(data["sequence"]["name"], str), "Missing sequence name")
    if hardware:
        require(live and session and data.get("key") == session["key"], "Connect hardware first")
        serial = session["serial"]
        rack = local_rack()
        require(rack and rack == session["rack"], "Rack changed. Scan and connect again.")
        limits = json.loads((ROOT / "limits.json").read_text(encoding="utf8"))
        require(limits == session["limits"], "Limits changed. Reconnect.")
    for q in plans:
        require(type(q["total"]) is int and q["total"] > 0 and isinstance(q["variables"], dict)
                and type(q["index"]) is int, "Invalid iteration")
        if hardware:
            translate(q, limits, rack["slots"])
    folder = LOG / (datetime.now().strftime("%Y%m%d-%H%M%S-%f-") + secrets.token_hex(3))
    folder.mkdir(parents=True)
    if hardware:
        (folder / "rack.json").write_text(json.dumps(rack))
        (folder / "limits.json").write_text(json.dumps(limits))
        for n, q in enumerate(plans):
            (folder / f"{n}.json").write_text(json.dumps(q))
    snapshot = dict(sequence=data["sequence"], hardware=hardware, serial=serial,
                    gap_ms=gap*1000, retain=retain, loop=loop, order=[q["index"] for q in plans], started=now())
    (folder / "snapshot.json").write_text(json.dumps(snapshot), encoding="utf8")
    job = dict(state="Running", hardware=hardware, busy=True, pause=False, abort=False,
               done=0, retain=retain, loop=loop, count=len(plans), id=folder.name,
               recent=[], iterations=plans[0].get("count"),
               units={v["name"]: v["unit"] for v in data["sequence"].get("vars", [])
                      if v.get("unit")})
    record(folder, event="Queued", **snapshot | {"sequence": data["sequence"]["name"]})
    threading.Thread(target=worker, args=(folder, plans, hardware, serial, gap, loop, retain)).start()
    return status()


def api(path, data):
    global session
    with lock:
        if path == "status":
            return dict(status(), supportsHold=True, connected=bool(session and data.get("key") == session["key"]))
        if path == "history":
            return [x.name for x in sorted((x for x in LOG.glob("*") if x.is_dir()), key=lambda x: x.stat().st_mtime_ns, reverse=True)[:100]]
        if path == "details":
            require(data["id"] in api("history", {}), "Unknown run")
            folder = LOG / data["id"]
            return dict(snapshot=json.loads((folder/"snapshot.json").read_text(encoding="utf8")),
                        events=[json.loads(line) for line in
                                (folder/"events.jsonl").read_text(encoding="utf8").splitlines()])
        if path in ("pause", "resume", "abort"):
            require(not job.get("retain") or path=="abort", "Use Stop to release a hold")
            require(job["busy"] and not job["abort"], "Queue already stopped")
            job.update(pause=path == "pause", abort=path == "abort",
                       state={"pause": "Pause requested" if job["hardware"] else "Paused",
                              "resume": "Running", "abort": "Stopping"}[path])
            record(LOG/job["id"], event=path)
            return status()
        require(not job["busy"], "Queue active")
        if path == "scan":
            return inventory()
        if path == "check":
            plans = data["plans"]
            require(0 < len(plans) <= 10000, "Invalid queue")
            profile = ROOT/"limits.json"
            if not profile.is_file():
                profile = ROOT/"limits.example.json"
            limits = json.loads(profile.read_text(encoding="utf8"))
            rack = local_rack()
            slots = rack["slots"] if rack else SLOTS
            compile_sdk = installed("oasm.weiyi")
            for i, q in enumerate(plans):
                try:
                    _, stages = translate(q, limits, slots)
                    if compile_sdk:
                        assemble_offline(stages)
                except Exception as exc:
                    raise ValueError(f"Shot {i+1}, iteration {q['index']}: {exc}") from exc
            detail = ("SDK assembled main/RWG stages, excluding initialization and FLEX."
                      if compile_sdk else "Translation only. oasm.weiyi unavailable.")
            return (f"{len(plans)} shot(s) passed translation with {profile.name}. "
                    f"RWG slots {list(slots)}. {detail} No hardware accessed.")
        if path == "connect":
            session = None
            info = inventory()
            require(live and info["limits"] and all(info["drivers"][k] for k in
                    ("wys", "oasm.weiyi", "serial", "PyD3XX")), "Need --live, limits.json and lab drivers")
            require(info["rack"] and info["rack"] == data.get("rack"), "Review local wys.py and rescan")
            require(data["serial"] in [r["device"] for r in info["ports"]], "Serial port unavailable")
            require(data.get("confirmed") is True, "Confirm the rack mapping")
            require(info["limits"] == data.get("limits"), "Limits changed. Scan again.")
            if (ROOT/"rack_probe.py").exists():
                require(all(any(str(r["slot"]) == str(s) and "rwg" in r["model"].lower()
                                for r in info["cards"]) for s in info["slots"]), "Rack mismatch")
            session = dict(key=secrets.token_hex(20), serial=data["serial"], limits=info["limits"], rack=info["rack"])
            return session
        if path == "disconnect":
            session = None
            return {}
        if path == "run":
            return submit(data)
        raise ValueError("Unknown operation")


class Handler(BaseHTTPRequestHandler):
    def reply(self, obj, code=200, mime="application/json"):
        payload = obj if isinstance(obj, bytes) else json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime+"; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        name = self.path.lstrip("/") or "index.html"
        if self.headers.get("Host") != self.server.host or name not in STATIC:
            return self.reply("Denied", 403)
        content = (ROOT/name).read_bytes()
        if name == "index.html":
            content = content.replace(b"<head>", ('<head><meta name="api" content="'+token+'">').encode())
        self.reply(content, mime=mimetypes.guess_type(name)[0])

    def do_POST(self):
        try:
            require(self.headers.get("Host") == self.server.host and
                    self.headers.get("Origin") == "http://"+self.server.host and
                    self.headers.get("X-Cicero") == token, "Invalid origin")
            size = int(self.headers["Content-Length"])
            require(0 < size <= 32*1024*1024, "Queue exceeds 32 MiB. Split the scan.")
            answer = api(self.path.removeprefix("/api/"), json.loads(self.rfile.read(size)))
        except Exception as e:
            return self.reply(str(e), 400)
        self.reply(answer)

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    live = args.live
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    server.host = f"127.0.0.1:{server.server_port}"
    url = "http://"+server.host
    print(url, "Live requests enabled" if live else "Simulation only", flush=True)
    if not args.no_browser:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        with lock:
            if job["busy"]:
                job["abort"] = True
