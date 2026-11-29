"""Render the Fetch film: frames in parallel, piped to ffmpeg with the mix; loudness -14 LUFS, AAC at 48 kHz.
Then review frames and a contact sheet, so a person can look before anything is uploaded.

  FILM_WORK=<work-dir> python video/film/render.py   -> <work-dir>/fetch-film.mp4, review/*.jpg, sheet.jpg
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from multiprocessing import Pool
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from film import DUR, FPS, H, W, WORK, S, app_meta, render  # noqa: E402

MAX_S = 179.0           # the brief allows 3:00; the film stays at 2:59 at most (a speed-up of a few percent at most)


def job(i): return render(i / FPS).tobytes()


def main():
    assert app_meta().get("frames"), "no recording of the web app (record_app.py): the film never ships a stand-in"
    assert DUR / MAX_S < 1.045, f"the film is {DUR} s: too long to fit 3:00 without hurrying the voices"
    n = int(DUR * FPS); t0 = time.time()
    raw = WORK / "_film_raw.mp4"
    ff = subprocess.Popen(["ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
                           "-i", str(WORK / "mix.wav"), "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "medium", "-crf", "18",
                           "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-shortest", str(raw.with_suffix(".mkv"))], stdin=subprocess.PIPE)
    with Pool(os.cpu_count() or 2) as p:
        for b in p.imap(job, range(n), chunksize=8):
            ff.stdin.write(b)
    ff.stdin.close(); ff.wait()
    speed = max(1.0, DUR / MAX_S)
    out = WORK / "fetch-film.mp4"
    vf = f"setpts=PTS/{speed:.4f}" if speed > 1 else "null"
    # Loudness -14 LUFS with ONE gain for the whole film (measured first), then a peak limiter at -1.5 dB. A dynamic
    # loudnorm would lift the quiet parts, like the opening score, up to the voices: the mix's own balance is kept instead.
    pre = f"atempo={speed:.4f}," if speed > 1 else ""
    m = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(raw.with_suffix(".mkv")), "-vn", "-af", pre + "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json",
                        "-f", "null", "-"], capture_output=True, text=True).stderr
    gain = -14.0 - float(json.loads(m[m.rindex("{"):m.rindex("}") + 1])["input_i"])
    af = pre + f"volume={gain:.2f}dB,alimiter=limit=0.84:level=0,aresample=48000"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(raw.with_suffix(".mkv")), "-filter_complex", f"[0:v]{vf}[v];[0:a]{af}[a]",
                    "-map", "[v]", "-map", "[a]", "-r", str(FPS), "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p",
                    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-movflags", "+faststart", str(out)], check=True)
    raw.with_suffix(".mkv").unlink()
    dur = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(out)],
                               capture_output=True, text=True).stdout)
    ar = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate", "-of", "csv=p=0", str(out)],
                        capture_output=True, text=True).stdout.strip()
    print("film", round(dur, 2), "s, speed", round(speed, 3), "audio", ar, "Hz, gain", round(gain, 2), "dB, rendered in", round(time.time() - t0), "s")
    assert dur <= 179.5, "the film is longer than 2:59"

    # review frames: the opening, the problem, every app scene, the real run, STOP, partners, criteria, the end
    rv = WORK / "review"; rv.mkdir(exist_ok=True)
    picks = [("01-open", S("open")["end"] - 0.5), ("02-problem", S("agent")["start"] + S("agent")["voice_dur"] * 0.55),
             ("03-recipe", S("meet")["end"] - 0.6), ("04-app-teach", S("owner")["end"] - 0.4), ("05-app-backtest", S("ask")["end"] - 0.4),
             ("06-app-live", S("live")["end"] - 0.4), ("07-app-new", S("new")["end"] - 0.4), ("08-app-result", S("result")["end"] - 0.4),
             ("09-app-judge", S("judge")["end"] - 0.4), ("10-app-judge-result", S("judge_res")["end"] - 0.4),
             ("11-real-run", S("run")["end"] - 0.6), ("12-stop", S("stop")["end"] - 1.0), ("13-partners", S("tech")["end"] - 0.5),
             ("14-criteria", S("results")["end"] - 0.3), ("15-end", S("end")["end"] - 1.2)]
    files = []
    for name, t in picks:
        f = rv / f"{name}.jpg"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t / speed:.2f}", "-i", str(out), "-frames:v", "1", "-q:v", "3", str(f)], check=True)
        files.append(f)
    ims = [Image.open(f).resize((640, 360)) for f in files]
    cols = 3; rows = (len(ims) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * 640, rows * 360), (255, 255, 255))
    for i, im in enumerate(ims): sheet.paste(im, ((i % cols) * 640, (i // cols) * 360))
    sheet.save(WORK / "sheet.jpg", quality=85)
    (WORK / "film.json").write_text(json.dumps({"duration_s": round(dur, 2), "speed": round(speed, 3), "audio_hz": ar,
                                               "frames": [f.name for f in files]}, indent=1), encoding="utf-8")


if __name__ == "__main__":
    main()
