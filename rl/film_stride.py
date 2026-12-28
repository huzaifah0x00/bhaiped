"""Local tracking-camera replay at half speed. No display server required with EGL."""

from PIL import Image, ImageDraw, ImageFont

from stride import Biped, Path, Simulator, argparse, mj, np, subprocess


def render(z, path, title, preview=False):
    env = Biped()
    m, d = env.m, env.d
    m.geom_size[env.floor, :2] = 0
    m.vis.quality.shadowsize = 1024
    w, h = 960, 540
    cam = mj.MjvCamera()
    mj.mjv_defaultCamera(cam)
    cam.distance = 0.54
    cam.elevation = -9
    cam.azimuth = 115

    def font(size):
        return ImageFont.truetype("DejaVuSans.ttf", size)

    big, small = font(22), font(16)
    cmd = [
        "ffmpeg",
        "-loglevel",
        "error",
        "-y",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "rgb24",
        "-s",
        f"{w}x{h}",
        "-r",
        "25",
        "-i",
        "-",
        "-c:v",
        "libx264",
        "-crf",
        "18",
        "-preset",
        "veryfast",
        "-threads",
        "2",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        str(path),
    ]
    if not preview:
        proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    try:
        with mj.Renderer(m, height=h, width=w) as renderer:
            for i, row in enumerate(z):
                if preview and i != min(61, len(z) - 1):
                    continue
                d.qpos[:] = row[22:37]
                mj.mj_forward(m, d)
                cam.lookat[:] = [row[22] + 0.022, 0, 0.105]
                cam.lookat[1] = row[23]
                renderer.update_scene(d, camera=cam)
                im = Image.fromarray(renderer.render())
                draw = ImageDraw.Draw(im, "RGBA")
                draw.rectangle((0, 0, w, 51), fill=(11, 22, 36, 235))
                draw.text((19, 11), title, font=big, fill="white")
                draw.text(
                    (w - 18, 16),
                    f"SIM     0.5×      {(0.02 * i + 0.02):5.2f} s      {row[4]:.2f} m",
                    font=small,
                    anchor="rt",
                    fill="white",
                )
                draw.rectangle((0, h - 58, w, h), fill=(11, 22, 36, 235))
                for j, (label, color) in enumerate(
                    [("LEFT", "#61d9c4"), ("RIGHT", "#ffb962")]
                ):
                    y = h - 49 + j * 23
                    draw.text((16, y - 2), label, font=small, fill=color)
                    for k in range(len(z)):
                        strength = z[k, 1 + j] + z[k, 3]
                        if strength > 0.05:
                            x = 85 + k * 1.7
                            draw.rectangle(
                                (x, y, x + 1.7, y + 13),
                                fill=color if k <= i else "#506173",
                            )
                x = 85 + i * 1.7
                draw.line((x, h - 55, x, h - 3), width=3, fill="white")
                if preview:
                    im.save(path)
                else:
                    proc.stdin.write(im.tobytes())
    finally:
        if not preview:
            proc.stdin.close()
            if proc.wait():
                raise RuntimeError("ffmpeg failed")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("policy", type=Path)
    ap.add_argument("output", type=Path)
    ap.add_argument("--title", default="Bhai-ped   /   v7")
    ap.add_argument("--motor", type=float, default=315)
    ap.add_argument("--slew", type=float, default=240)
    ap.add_argument("--pwm", action="store_true")
    ap.add_argument("--seed", type=int, default=-1)
    a = ap.parse_args()
    z = Simulator(a.motor, a.slew, a.pwm)(np.load(a.policy), 500, a.seed)
    render(z, a.output, a.title, a.output.suffix == ".png")
