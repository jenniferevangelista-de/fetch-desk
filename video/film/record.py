"""Two real, unattended runs of the Fetch CLI, seen through its live monitor (web/monitor.html), for the film.

  python video/film/record.py <work-dir>   -> <work-dir>/rec/{run,stop}/*.jpg, rec/meta.json, rec/run.txt, rec/stop.txt

1. run:  the full shift, both examples, one case every 0.65 s so the eye can follow it (--pace). Nobody touches anything:
         recipes run live, the two new cases go to the agent (recorded real Claude runs, replayed through the same guards).
2. stop: a shift whose sample tools answer slowly (--slow), and STOP pressed in the monitor 3 s in: the call in flight
         is cancelled. Afterwards a person clears the kill switch (node cli.mjs resume), as the README says.
Frames are real screenshots of the monitor with their time stamps; the film shows the one due at each moment.
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
WORK = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent / "work"
REC = WORK / "rec"
TRACES = WORK / "traces"


def wait_up(port: int, max_s: float = 20.0):
    t0 = time.time()
    while time.time() - t0 < max_s:
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=1).read()
            return
        except Exception:
            time.sleep(0.05)
    raise SystemExit(f"the monitor on port {port} did not start")


def shift(name: str, port: int, args: list[str]):
    log = open(REC / f"{name}.txt", "w", encoding="utf-8")
    return subprocess.Popen(["node", "cli.mjs", "run", "--monitor", "--port", str(port), "--traces", str(TRACES), *args],
                            cwd=ROOT, stdout=log, stderr=subprocess.STDOUT)


def shoot(page, folder: Path, done, click_at=None):
    folder.mkdir(parents=True, exist_ok=True)
    frames, t0, clicked, i = [], time.time(), None, 0
    while True:
        t = time.time() - t0
        if done(t):
            break
        if click_at is not None and clicked is None and t >= click_at:
            page.click("#stop")
            clicked = time.time() - t0
        f = folder / f"{i:05d}.jpg"
        page.screenshot(path=str(f), type="jpeg", quality=90)
        frames.append([round(t, 3), f.name])
        i += 1
    return frames, round(time.time() - t0, 3), clicked


def main():
    REC.mkdir(parents=True, exist_ok=True)
    TRACES.mkdir(parents=True, exist_ok=True)
    subprocess.run(["node", "cli.mjs", "resume"], cwd=ROOT, capture_output=True)       # start from a clear kill switch
    meta = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1100, "height": 620}, device_scale_factor=1.25, color_scheme="dark")
        page = ctx.new_page()

        # 1. the full unattended shift
        p = shift("run", 8765, ["--pace", "0.65", "--hold", "1.5"])
        wait_up(8765)
        page.goto("http://127.0.0.1:8765/")
        page.wait_for_selector("#tot")
        end = {"t": None}

        def run_done(t):
            if p.poll() is not None and end["t"] is None:
                end["t"] = t
            return end["t"] is not None and t > end["t"] + 0.4 or t > 90
        frames, dur, _ = shoot(page, REC / "run", run_done)
        p.wait(timeout=30)
        meta["run"] = {"frames": frames, "dur": dur}

        # 2. STOP pressed in the monitor while a tool call is in flight
        p = shift("stop", 8766, ["--scenario", "petshop", "--slow", "1500", "--pace", "0.3", "--hold", "4"])
        wait_up(8766)
        page.goto("http://127.0.0.1:8766/")
        page.wait_for_selector("#tot")
        frames, dur, clicked = shoot(page, REC / "stop", lambda t: t > 7.2, click_at=3.0)
        p.wait(timeout=30)
        meta["stop"] = {"frames": frames, "dur": dur, "click": round(clicked, 3)}
        banner = page.inner_text("#banner")
        meta["stop"]["banner"] = banner
        ctx.close()
        browser.close()
    subprocess.run(["node", "cli.mjs", "resume"], cwd=ROOT, capture_output=True)       # a person clears the kill switch
    run_txt = (REC / "run.txt").read_text(encoding="utf-8")
    meta["run"]["summary"] = next((ln for ln in run_txt.splitlines() if ln.startswith("finished:")), "")
    (REC / "meta.json").write_text(json.dumps(meta, indent=1), encoding="utf-8")
    print("run:", len(meta["run"]["frames"]), "frames,", meta["run"]["dur"], "s |", meta["run"]["summary"])
    print("stop:", len(meta["stop"]["frames"]), "frames, click at", meta["stop"]["click"], "s |", banner)
    assert meta["run"]["summary"], "the shift did not finish"
    assert "Stopped" in banner and "mid-call" in banner, "STOP did not cancel a call in flight"


if __name__ == "__main__":
    main()
