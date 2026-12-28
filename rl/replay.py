"""Interactive slow-motion replay of the latest saved FlashSAC actor."""
import argparse
import json
from pathlib import Path
import time
import tkinter as tk
from tkinter import ttk

import mujoco as mj
from PIL import Image, ImageTk

from biped import LEGACY_ACTOR, Biped, DT
from play import load


class Replay:
    def load_checkpoint(self):
        for attempt in range(2):
            path = self.checkpoint.resolve()
            if path == self.loaded:
                return
            try:
                policy = load(path, None)
                target = self.requested_speed
                if target is None:
                    if policy.actor_size == LEGACY_ACTOR:
                        target = .3
                    else:
                        target = json.loads((path / "evaluation.json").read_text())["target"]
            except FileNotFoundError:
                if attempt:
                    raise
                continue  # checkpoint rotated during loading
            self.loaded, self.policy, self.speed = path, policy, target
            print(f"Watching {path.name} at {target} m/s", flush=True)
            return

    def __init__(self, root, checkpoint, speed):
        self.root = root
        self.checkpoint = checkpoint
        self.loaded = None
        self.loaded = None
        self.requested_speed = speed
        self.load_checkpoint()
        self.env = Biped(speed=self.speed, legacy=self.policy.actor_size == LEGACY_ACTOR)
        self.rate = tk.DoubleVar(value=.5)
        self.follow = tk.BooleanVar(value=True)
        self.paused = self.done = False
        self.camera = mj.MjvCamera()
        self.camera.distance = .55
        self.camera.azimuth = 120
        self.camera.elevation = -12
        self.env.m.vis.quality.shadowsize = 2048
        self.renderer = mj.Renderer(self.env.m, height=480, width=800)

        root.title(f"Bhai-ped  |  Slow motion  |  {checkpoint.parent.name}/{checkpoint.name}")
        root.resizable(False, False)
        self.status = ttk.Label(root, padding=10)
        self.status.pack(fill="x")
        self.image = tk.Label(root, borderwidth=0)
        self.image.pack()
        controls = ttk.Frame(root, padding=8)
        controls.pack(fill="x")
        self.pause = ttk.Button(controls, text="Pause", command=self.toggle)
        self.pause.pack(side="left")
        ttk.Button(controls, text="Step", command=self.step).pack(side="left")
        ttk.Button(controls, text="Replay", command=self.reset).pack(side="left")
        for rate in (.1, .25, .5, 1.):
            ttk.Radiobutton(controls, text=f"{rate:g}×", value=rate,
                            variable=self.rate).pack(side="left", padx=5)
        ttk.Checkbutton(controls, text=f"Follow {checkpoint.name}", variable=self.follow).pack(side="right")
        for key, angle in (("Side", 90), ("Front", 180), ("Angle", 120)):
            ttk.Button(controls, text=key, width=5,
                       command=lambda a=angle: self.view(a)).pack(side="left")
        root.bind("<space>", lambda e: self.toggle())
        root.bind("<Right>", lambda e: self.step())
        self.reset()
        root.after(1, self.tick)

    def reset(self):
        if self.follow.get():
            self.load_checkpoint()
        self.obs, _ = self.env.reset(options={"speed": self.speed})
        self.start = self.env.d.subtree_com[1].copy()
        self.done = False
        self.next = time.monotonic() + .35
        self.draw()

    def toggle(self):
        self.paused = not self.paused
        self.pause.config(text="Resume" if self.paused else "Pause")
        self.next = time.monotonic()

    def step(self):
        if not self.paused:
            self.toggle()
        self.advance()

    def view(self, angle):
        self.camera.azimuth = angle
        self.draw()

    def advance(self):
        if self.done:
            self.reset()
            return
        action = self.policy(self.obs[None, :self.env.actor_size])[0]
        self.obs, _, fell, timeout, _ = self.env.step(action)
        self.done = fell or timeout
        self.next = time.monotonic() + (.8 if self.done else DT / self.rate.get())
        self.draw()

    def draw(self):
        d = self.env.d
        self.camera.lookat[:] = [*d.qpos[:2], .1]
        self.renderer.update_scene(d, camera=self.camera)
        self.frame = ImageTk.PhotoImage(Image.fromarray(self.renderer.render()))
        self.image.configure(image=self.frame)
        x, y, _ = d.subtree_com[1] - self.start
        self.status.config(text=f"{self.loaded.name}     Target {self.env.target:.2f} m/s"
                           f"     Time {d.time:.2f} s     Forward {100*x:+.1f} cm     Sideways {100*y:+.1f} cm")

    def tick(self):
        if not self.paused and time.monotonic() >= self.next:
            self.advance()
        delay = 25 if self.paused else max(1, min(25, int(1000 * (self.next - time.monotonic()))))
        self.root.after(delay, self.tick)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("checkpoint", type=Path, nargs="?", default=Path("runs/bent/best"))
    parser.add_argument("--speed", type=float, help="override checkpoint speed in m/s")
    args = parser.parse_args()
    window = tk.Tk()
    replay = Replay(window, args.checkpoint, args.speed)
    try:
        window.mainloop()
    finally:
        replay.renderer.close()
