#!/usr/bin/env python3
"""Timelapse for prints that don't run through OctoPrint (SD card): pulls a frame from the OctoPi camera every few seconds.

  record.py start <name> [--interval 10] [--max-hours 16]   capture into frames-<name>/, then build <name>.mp4
  record.py stop  <name>                                    finish now and build the video
  record.py build <name> [--all]                            (re)build <name>.mp4 from the frames; --all = no trimming

It can start before the print and needs no end signal: a frame counts as "active" when it differs from the one before
(only the bed area is compared: the bed moves all the time while printing). Capture stops 20 min after a print (>= 1 h of activity) goes still,
and the video keeps only the longest active stretch, so the heat-up before and the finished bed after are cut.
Run it detached so it survives the terminal (see README "Timelapse")."""
import collections, csv, io, os, socket, subprocess, sys, tempfile, time, urllib.request
import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
HOST, PATH = "octopi.local", "/webcam/?action=snapshot"
THR = 1.0      # mean abs difference (0-255, 64x48 grey) between frames; a still scene measures ~0.25 on this camera
DARK = 20      # mean brightness below this = lights off, can't tell movement from stillness
FPS = 30

def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)

def grab(ip):
    """One JPEG from the camera; falls back to the last known address if the .local name stops resolving."""
    urls = [f"http://{HOST}{PATH}"] + ([f"http://{'[' + ip + ']' if ':' in ip else ip}{PATH}"] if ip else [])
    for u in urls:
        try:
            b = urllib.request.urlopen(u, timeout=8).read()
            if b[:2] == b"\xff\xd8":
                return b
        except Exception as e:
            err = e
    raise RuntimeError(err)

def small(jpeg):
    """Grey 64x48 thumbnail, cut to the bed area (lower 45 %, left 70 %). The rest of the view can hold things that change
    without any printing (a monitor was in frame on 2026-11-30); the bed moves in Y all the time during a print."""
    g = np.asarray(Image.open(io.BytesIO(jpeg)).convert("L").resize((64, 48), Image.BILINEAR), dtype=float)
    return g[26:, :45]

def start(name, interval, max_hours):
    d = os.path.join(HERE, f"frames-{name}"); os.makedirs(d, exist_ok=True)
    stop_file = os.path.join(d, "STOP")
    if os.path.exists(stop_file): os.remove(stop_file)
    n = len([f for f in os.listdir(d) if f.endswith(".jpg")])       # resume numbering after a restart
    meta = open(os.path.join(d, "frames.csv"), "a", newline=""); w = csv.writer(meta)
    try: ip = socket.getaddrinfo(HOST, 80)[0][4][0]
    except Exception: ip = None
    recent = collections.deque(maxlen=round(1200 / interval))        # last 20 min: True/False, or None when dark
    arm = round(3600 / interval)   # a print = 1 h of movement; shorter (failed) attempts don't arm the auto-stop
    printing_frames = 0; prev = None; fails = 0; t0 = time.monotonic(); nxt = t0; told_dark = False
    log(f"capturing every {interval} s into {d} (camera {HOST} / {ip}); auto-stop 20 min after the print ends, cap {max_hours} h")
    while True:
        if os.path.exists(stop_file): log("stop requested"); break
        if time.monotonic() - t0 > max_hours * 3600: log("time cap reached"); break
        try:
            jpeg = grab(ip); fails = 0
        except Exception as e:
            fails += 1
            if fails in (1, 10) or fails % 60 == 0: log(f"camera not reachable ({fails} in a row): {e}")
        else:
            g = small(jpeg); bright = g.mean(); diff = 0.0 if prev is None else float(np.abs(g - prev).mean()); prev = g
            open(os.path.join(d, f"{n:06d}.jpg"), "wb").write(jpeg)
            w.writerow([n, time.strftime("%Y-%m-%d %H:%M:%S"), f"{diff:.2f}", f"{bright:.0f}"]); meta.flush(); n += 1
            if bright < DARK:
                recent.append(None)
                if not told_dark: log("frames are dark (lights off?): the timelapse will be black and the end of the print can't be detected"); told_dark = True
            else:
                recent.append(diff > THR); told_dark = False
            last5 = list(recent)[-round(300 / interval):]
            if len(last5) >= 10 and sum(1 for a in last5 if a) >= 0.7 * len(last5):
                printing_frames += 1
                if printing_frames == arm: log("print detected (1 h of movement)")
            if n % round(1800 / interval) == 0: log(f"{n} frames, last diff {diff:.2f}, brightness {bright:.0f}")
            if (printing_frames >= arm and len(recent) == recent.maxlen and None not in recent
                    and sum(recent) <= 0.05 * len(recent)):
                log("no movement for 20 min after the print: finished"); break
        nxt += interval
        time.sleep(max(0.0, nxt - time.monotonic()))
    meta.close()
    build(name, False)

def build(name, keep_all):
    d = os.path.join(HERE, f"frames-{name}")
    rows = [r for r in csv.reader(open(os.path.join(d, "frames.csv"))) if os.path.exists(os.path.join(d, f"{int(r[0]):06d}.jpg"))]
    if not rows: sys.exit("no frames")
    lo, hi = 0, len(rows)
    if not keep_all:
        act = np.array([float(r[2]) > THR for r in rows], dtype=float)
        k = min(31, len(act)); sm = np.convolve(act, np.ones(k) / k, mode="same") >= 0.5       # ~5 min smoothing
        best = (0, 0); i = 0
        while i < len(sm):
            if sm[i]:
                j = i
                while j < len(sm) and sm[j]: j += 1
                if j - i > best[1] - best[0]: best = (i, j)
                i = j
            else: i += 1
        if best[1] - best[0] >= 60: lo, hi = max(0, best[0] - 12), min(len(rows), best[1] + 12)   # 2 min margin each side
        else: log("no long active stretch found, keeping every frame")
    tmp = tempfile.mkdtemp(prefix="tl-")
    for i, r in enumerate(rows[lo:hi]):
        os.symlink(os.path.join(d, f"{int(r[0]):06d}.jpg"), os.path.join(tmp, f"{i:06d}.jpg"))
    out = os.path.join(HERE, f"{name}.mp4")
    r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", os.path.join(tmp, "%06d.jpg"),
                        "-vf", "tpad=stop_mode=clone:stop_duration=2", "-c:v", "libx264", "-crf", "20", "-pix_fmt", "yuv420p", out],
                       capture_output=True, text=True)
    for f in os.listdir(tmp): os.remove(os.path.join(tmp, f))
    os.rmdir(tmp)
    if r.returncode: sys.exit("ffmpeg failed: " + r.stderr[-800:])
    log(f"{out}: frames {lo}..{hi - 1} of {len(rows)} ({rows[lo][1]} to {rows[hi - 1][1]}), {(hi - lo) / FPS:.0f} s of video")

def main():
    a = sys.argv[1:]
    if len(a) < 2 or a[0] not in ("start", "stop", "build"): sys.exit(__doc__)
    opt = lambda k, dflt: float(a[a.index(k) + 1]) if k in a else dflt
    if a[0] == "start": start(a[1], opt("--interval", 10), opt("--max-hours", 16))
    elif a[0] == "stop": open(os.path.join(HERE, f"frames-{a[1]}", "STOP"), "w").close(); print("stopping; the video is built when the current frame finishes")
    else: build(a[1], "--all" in a)

main()
