#!/usr/bin/env python3
"""MuJoCo physics sim of the biped, driven by the firmware's servo stream ("S <servo name> <degrees>" on stdin).

The desktop and browser simulators share model.xml and its v7 CAD meshes. The pelvis can
move freely on the floor or be fixed in the air for stand mode.

    sim/run.sh physics                         live viewer
    sim/run.sh physics --demo [pose number]    cycle through low-torque pose examples
    sim/run.sh physics --manual                move grouped joints with the arrow keys
    sim/run.sh physics --record step.mp4 12    record 12 s of firmware, simulate it, write a video and a summary
"""
import sys
import threading
import time
from pathlib import Path
from queue import SimpleQueue
from xml.etree import ElementTree as ET

import mujoco
import numpy as np

from fk import JOINTS, LEGS, SIGN

MODEL_PATH = Path(__file__).resolve().with_name("model.xml")
MESH_DIR = MODEL_PATH.parent / "meshes"
SETTLE = 0.5  # s of simulation before the firmware's clock starts: the robot drops onto its feet
START_POSE = 0.05  # s: commands this soon after the first one are the pose the robot starts in
# Highlight each servo and its output horn. The two hip-roll
# cases share the pelvis mesh, so use their individual roll carriers instead.
MOTOR_MESHES = {
    "HIP_ROLL": ("roll_print", "roll_horn"),
    "HIP": ("roll_servo", "thigh_horn"),
    "KNEE": ("thigh_servo", "shank_horn"),
    "ANKLE": ("shank_servo", "foot_horn"),
}
TORQUE_COLOR_STOPS = (0., 0.65, 1., 1.5)  # fractions of the motor torque limit
TORQUE_RGB = ((0.24, 0.72, 0.42), (1., 0.68, 0.12), (1., 0.21, 0.12), (0.65, 0.01, 0.09))


def build_xml(*, hanging=False, mesh_dir=MESH_DIR):
    scene = ET.parse(MODEL_PATH).getroot()
    scene.find("compiler").set("meshdir", str(mesh_dir))
    if hanging:
        pelvis = scene.find("./worldbody/body[@name='pelvis']")
        pelvis.remove(pelvis.find("freejoint"))
        x, y, z = map(float, pelvis.get("pos").split())
        pelvis.set("pos", f"{x:g} {y:g} {z + 0.148:.8g}")
    return ET.tostring(scene, encoding="unicode")


def model(*, hanging=False):
    return mujoco.MjModel.from_xml_string(build_xml(hanging=hanging))


def servo_to_ctrl(name, deg):
    """Firmware servo angle (deg, offsets removed) -> joint angle (rad) for MuJoCo."""
    return np.radians(SIGN.get(name, 1) * (deg - 90))


def parse(line):
    p = line.split()
    if len(p) == 3 and p[0] == "S" and p[1].split("_", 1)[0] in LEGS:
        return p[1], float(p[2])
    return None


def settle(m, d, seconds=SETTLE):
    """Start every servo at the commanded pose, let the robot drop onto its feet, then start the clock at 0."""
    for i in range(m.nu):
        d.qpos[m.jnt_qposadr[m.actuator_trnid[i, 0]]] = d.ctrl[i]
    mujoco.mj_forward(m, d)
    # put the lowest corner of the sole boxes just above the floor
    z = min(d.geom_xpos[g][2] - np.abs(d.geom_xmat[g].reshape(3, 3)[2]) @ m.geom_size[g]
            for g in (m.geom(f"{l}_sole").id for l in LEGS))
    d.qpos[2] -= z - 0.0005
    for _ in range(int(seconds / m.opt.timestep)):
        mujoco.mj_step(m, d)
    d.time = 0


def status(m, d):
    """Pelvis height (mm), roll/pitch (deg), and which soles touch the floor."""
    w, x, y, z = d.qpos[3:7]
    roll = np.degrees(np.arctan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)))
    pitch = np.degrees(np.arcsin(np.clip(2 * (w * y - z * x), -1, 1)))
    touching = set()
    for c in d.contact[:d.ncon]:
        for g in (c.geom1, c.geom2):
            n = m.geom(g).name
            if n.endswith("_sole"):
                touching.add(n.split("_")[0][0])
    return d.qpos[2] * 1000, roll, pitch, "".join(sorted(touching)) or "-"


def run_timeline(timeline, seconds, fps=30, video=None, log_every=0.25):
    """Simulate a list of (t, servo name, deg) for `seconds` after the first command. Returns frames (if video) and
    a status log. Times in both count from the first command."""
    m = model()
    d = mujoco.MjData(m)
    ids = {m.actuator(i).name: i for i in range(m.nu)}
    t0 = timeline[0][0] if timeline else 0
    k = 0
    while k < len(timeline) and timeline[k][0] <= t0 + START_POSE:
        d.ctrl[ids[timeline[k][1]]] = servo_to_ctrl(timeline[k][1], timeline[k][2])
        k += 1
    settle(m, d)
    renderer = mujoco.Renderer(m, 480, 640) if video else None
    cam = mujoco.MjvCamera()
    cam.azimuth, cam.elevation, cam.distance = 150, -15, 0.6
    frames, log, next_frame, next_log = [], [], 0.0, 0.0
    while d.time < seconds:
        while k < len(timeline) and timeline[k][0] <= d.time + t0:
            d.ctrl[ids[timeline[k][1]]] = servo_to_ctrl(timeline[k][1], timeline[k][2])
            k += 1
        mujoco.mj_step(m, d)
        if renderer and d.time >= next_frame:
            cam.lookat[:] = [d.qpos[0], d.qpos[1], 0.08]
            renderer.update_scene(d, cam)
            frames.append(renderer.render())
            next_frame += 1 / fps
        if d.time >= next_log:
            feet = [d.site_xpos[m.site(f"{l}_sole").id] * 1000 for l in LEGS]
            log.append((d.time, *status(m, d), *feet[0][[0, 2]], *feet[1][[0, 2]]))
            next_log += log_every
    return frames, log


def record(path, seconds):
    """Read the firmware stream for `seconds` of wall time, stamping each command, then simulate it offline."""
    timeline, start = [], time.monotonic()
    done = threading.Event()

    def reader():
        for line in sys.stdin:
            p = parse(line)
            if p:
                timeline.append((time.monotonic() - start, *p))
            if done.is_set():
                break

    threading.Thread(target=reader, daemon=True).start()
    time.sleep(seconds)
    done.set()
    frames, log = run_timeline(list(timeline), seconds, video=path)
    import mediapy
    mediapy.write_video(path, frames, fps=30)
    print_log(log)
    print(f"wrote {path}")


def print_log(log):
    """Time since the first servo command, pelvis height and tilt, soles touching the floor (L/R), and the sole point
    under each ankle (the <leg>_sole site, on the bottom of the sole): its x (forward) and height, in mm."""
    print("   t s  pelvis z  roll  pitch  soles  L sole x      z  R sole x      z")
    for t, z, r, p, c, lx, lz, rx, rz in log:
        print(f"{t:6.2f}  {z:8.1f}  {r:+5.1f}  {p:+5.1f}  {c:>5}  {lx:+8.1f} {lz:6.1f}  {rx:+8.1f} {rz:6.1f}")


def motor_torque_demand(m, d):
    """Position servo torques before MuJoCo applies the force limits."""
    ctrl = np.clip(d.ctrl, *m.actuator_ctrlrange.T)
    offset, length_gain, velocity_gain = m.actuator_biasprm[:, :3].T
    return (m.actuator_gainprm[:, 0] * ctrl + offset
            + length_gain * d.actuator_length + velocity_gain * d.actuator_velocity)


def torque_color(usage):
    rgb = tuple(np.interp(usage, TORQUE_COLOR_STOPS, channel) for channel in zip(*TORQUE_RGB))
    return (*rgb, 1.)


def diagnostics(m, d, scene, show_mass=True, show_torque=True, show_arcs=True, *, motor_geoms=()):
    """Draw body COMs and motor torque diagnostics in the live viewer."""
    scene.ngeom = 0

    def geom(kind, pos, size, color, label="", end=None):
        if scene.ngeom >= scene.maxgeom:
            return
        g = scene.geoms[scene.ngeom]
        mujoco.mjv_initGeom(g, kind, np.array(size), np.array(pos), np.eye(3).ravel(),
                           np.array(color, dtype=np.float32))
        if end is not None:
            mujoco.mjv_connector(g, kind, size[0], np.array(pos), np.array(end))
        g.label = label
        scene.ngeom += 1

    if show_mass:
        for b in range(1, m.nbody):
            geom(mujoco.mjtGeom.mjGEOM_SPHERE, d.xipos[b], [0.002] * 3,
                 [0.25, 0.75, 1, 1], f"{m.body(b).name}: {m.body_mass[b] * 1000:.1f} g")

    limits = np.max(np.abs(m.actuator_forcerange), axis=1)
    demand = np.abs(motor_torque_demand(m, d)) / limits
    for geoms, usage in zip(motor_geoms, demand):
        m.geom_rgba[geoms] = torque_color(usage)

    names, values = [], []
    if show_torque:
        names = ["Green: low", "Motor"]
        values = ["Amber: high   Red: limit", "Applied / limit (Nm)   Demand"]
        for a, (torque, limit, usage) in enumerate(zip(d.actuator_force, limits, demand)):
            if show_arcs:
                color = torque_color(usage)
                j = m.actuator_trnid[a, 0]
                center, axis = d.xanchor[j], d.xaxis[j]
                # The arrow direction and length show the signed applied torque.
                if abs(torque) / limit > 0.005:
                    ref = np.eye(3)[np.argmin(abs(axis))]
                    u = np.cross(axis, ref)
                    u /= np.linalg.norm(u)
                    w = np.cross(axis, u)
                    angles = np.linspace(0, torque / limit * 1.7 * np.pi, 13)
                    points = center + 0.018 * (np.cos(angles)[:, None] * u + np.sin(angles)[:, None] * w)
                    for k in range(12):
                        kind = mujoco.mjtGeom.mjGEOM_ARROW if k == 11 else mujoco.mjtGeom.mjGEOM_CAPSULE
                        geom(kind, points[k], [0.0012] * 3, color, end=points[k + 1])
                geom(mujoco.mjtGeom.mjGEOM_SPHERE, center, [0.0025] * 3, color)
            overload = " OVER" if usage > 1.000001 else ""
            names.append(m.actuator(a).name)
            values.append(f"{torque:+.3f} / {limit:.2f}   {usage:6.1%}{overload}")
    names.extend(["Model mass", "M: mass labels"])
    values.extend([f"{m.body_mass.sum() * 1000:.1f} g (estimated)", "T: torque table"])
    return "\n".join(names), "\n".join(values)


# Model degrees, ordered by LEGS and JOINTS. Seed pose and target differ for the one-foot hold
# so the position servo has the angle error it needs to supply the static load.
DEMO_POSES = (
    ("10 deg shallow crouch", (0, 10, -10, 0) * 2, None),
    ("35 deg crouch", (0, 35, -35, 0) * 2, None),
    ("5 deg crouch, plate tipped 20 deg forward", (0, -15, -5, 0) * 2, None),
    ("Left-foot hold (seeded pose)",
     (-27.92, -12.10, -3, -2.59, 34.69, -6.14, -10.02, -4.72),
     (-29.63, -12.19, -2.91, -2.96, 34.79, -6.05, -10.10, -4.72)),
    ("Lowest load: straight legs, plate tipped 30 deg forward", (0, -30, 0, 0) * 2, None),
)
JOINT_LABELS = {"HIP_ROLL": "Hip roll", "HIP": "Hip pitch", "KNEE": "Knee", "ANKLE": "Ankle roll"}
MANUAL_GROUPS = (
    ("Crouch", {"HIP": 1, "KNEE": -1}),
    *((JOINT_LABELS[joint], {joint: 1}) for joint in JOINTS),
)
MANUAL_LEGS = (("Both legs", tuple(LEGS)), ("Left leg", ("LEFT",)), ("Right leg", ("RIGHT",)))
MANUAL_STEP_DEG = 2


def reset_demo_pose(m, d, index, *, hanging=False):
    """Start a static comparison with the left sole flat; then let physics take over."""
    _, seed, target = DEMO_POSES[index]
    mujoco.mj_resetData(m, d)
    d.qpos[m.jnt_qposadr[m.actuator_trnid[:, 0]]] = np.radians(seed)
    d.ctrl[:] = np.radians(seed if target is None else target)
    if hanging:
        mujoco.mj_forward(m, d)
        return
    sole = m.geom("LEFT_sole").id
    mujoco.mj_kinematics(m, d)
    mujoco.mju_mat2Quat(d.qpos[3:7], d.geom_xmat[sole].reshape(3, 3).T.copy().ravel())
    mujoco.mj_kinematics(m, d)
    d.qpos[2] += m.geom_size[sole, 2] - d.geom_xpos[sole, 2] + 0.00001
    mujoco.mj_forward(m, d)


def nudge_motor_targets(m, d, ids, group, legs, degrees):
    """Move the selected targets in model coordinates and respect the joint ranges."""
    step = np.radians(degrees)
    for leg in legs:
        for joint, direction in group.items():
            actuator = ids[f"{leg}_{joint}"]
            hinge = m.actuator_trnid[actuator, 0]
            target = d.ctrl[actuator] + step * direction
            d.ctrl[actuator] = np.clip(target, *m.jnt_range[hinge])


def manual_overlay(d, ids, group_index, side_index, pose):
    group_name, group = MANUAL_GROUPS[group_index]
    side_name, _ = MANUAL_LEGS[side_index]
    lines = [f"{group_name} | {side_name}"]
    for joint in group:
        targets = [f"{leg[0]} {np.degrees(d.ctrl[ids[f'{leg}_{joint}']]):+.1f} deg" for leg in LEGS]
        lines.append(f"{JOINT_LABELS[joint]} target   {'   '.join(targets)}")
    lines.extend([
        f"Left / Right: select   Up / Down: adjust {MANUAL_STEP_DEG} deg",
        "Space: choose legs   Home: reset pose",
        f"[ / ]: change pose ({pose + 1}/{len(DEMO_POSES)})",
    ])
    return "\n".join(lines)


def live(*, demo_pose=None, manual=False, hanging=False):
    import glfw
    import mujoco.viewer
    m = model(hanging=hanging)
    d = mujoco.MjData(m)
    ids = {m.actuator(i).name: i for i in range(m.nu)}
    motor_geoms = []
    for name in ids:
        leg, joint = name.split("_", 1)
        motor_geoms.append([m.geom(f"{leg}_{part}").id for part in MOTOR_MESHES[joint]])
    lock = threading.Lock()
    first = threading.Event()

    def reader():
        for line in sys.stdin:
            p = parse(line)
            if p:
                with lock:
                    d.ctrl[ids[p[0]]] = servo_to_ctrl(*p)
                if p[0] == "RIGHT_ANKLE":
                    first.set()
            else:
                print(line, end="")

    pose = len(DEMO_POSES) - 1 if manual else demo_pose
    group_index = side_index = 0
    if pose is not None:
        reset_demo_pose(m, d, pose, hanging=hanging)
    else:
        threading.Thread(target=reader, daemon=True).start()
        first.wait(5)
        with lock:
            settle(m, d)
    visible = {"mass": False, "torque_table": True}
    keys = SimpleQueue()

    threads = set(threading.enumerate())
    try:
        with mujoco.viewer.launch_passive(m, d, key_callback=keys.put, show_left_ui=False, show_right_ui=False) as v:
            threads = set(threading.enumerate()) - threads  # the viewer's render thread
            transparent_flag = mujoco.mjtVisFlag.mjVIS_TRANSPARENT
            with v.lock():
                transparency = v.opt.flags[transparent_flag]
                if pose is not None:
                    v.cam.azimuth, v.cam.elevation, v.cam.distance = 225, -12, 0.42
                    v.cam.lookat[:] = [0, 0, 0.22 if hanging else 0.09]
            start = time.monotonic() - d.time
            last_status = -1
            while v.is_running():
                behind = time.monotonic() - start - d.time
                if behind > 0.2:  # the window was stalled (dragged, suspended): skip the gap, do not replay it
                    start += behind
                with lock, v.lock():  # v.lock: the viewer's own thread reads m and d
                    while not keys.empty():
                        key = keys.get_nowait()
                        if key == ord("M"):
                            visible["mass"] = not visible["mass"]
                        elif key == ord("T"):
                            visible["torque_table"] = not visible["torque_table"]
                            # MuJoCo also binds T to transparency. Keep the previous rendering mode.
                            v.opt.flags[transparent_flag] = transparency
                        elif pose is not None and key in (ord("["), ord("]")):
                            pose = (pose + (1 if key == ord("]") else -1)) % len(DEMO_POSES)
                            reset_demo_pose(m, d, pose, hanging=hanging)
                            start = time.monotonic()
                        elif manual:
                            if key in (glfw.KEY_LEFT, glfw.KEY_RIGHT):
                                move = 1 if key == glfw.KEY_RIGHT else -1
                                group_index = (group_index + move) % len(MANUAL_GROUPS)
                            elif key in (glfw.KEY_UP, glfw.KEY_DOWN):
                                degrees = MANUAL_STEP_DEG if key == glfw.KEY_UP else -MANUAL_STEP_DEG
                                nudge_motor_targets(m, d, ids, MANUAL_GROUPS[group_index][1],
                                                    MANUAL_LEGS[side_index][1], degrees)
                            elif key == glfw.KEY_SPACE:
                                side_index = (side_index + 1) % len(MANUAL_LEGS)
                            elif key == glfw.KEY_HOME:
                                reset_demo_pose(m, d, pose, hanging=hanging)
                                start = time.monotonic()
                    while d.time < time.monotonic() - start:
                        mujoco.mj_step(m, d)
                    if os.environ.get('BIPED_SIM_LOG') and int(d.time) != last_status:
                        last_status = int(d.time)
                        height, roll, pitch, contacts = status(m, d)
                        lg, rg = (m.site(f'{leg}_sole').id for leg in ('LEFT', 'RIGHT'))
                        left, right = d.site_xpos[lg], d.site_xpos[rg]
                        clearances = []
                        for leg in ('LEFT', 'RIGHT'):
                            geom = m.geom(f'{leg}_sole').id
                            clearances.append((d.geom_xpos[geom, 2] - np.abs(d.geom_xmat[geom].reshape(3, 3)[2]) @ m.geom_size[geom]) * 1000)
                        print(f't={d.time:.1f}s height={height:.1f}mm roll={roll:.1f} pitch={pitch:.1f} contacts={contacts} right_x_from_left={(right[0]-left[0])*1000:.1f}mm sole_clearance_L/R={np.round(clearances, 1)}mm', flush=True)
                    transparency = v.opt.flags[transparent_flag]
                    text = diagnostics(m, d, v.user_scn, visible["mass"], visible["torque_table"],
                                       show_arcs=False, motor_geoms=motor_geoms)
                    hint = None
                    if manual:
                        hint = manual_overlay(d, ids, group_index, side_index, pose)
                    elif pose is not None:
                        title = f"{pose + 1}/{len(DEMO_POSES)}  {DEMO_POSES[pose][0]}"
                        hint = f"{title}\n{'Pelvis fixed in air' if hanging else 'Sole contact: ' + status(m, d)[3]}\n[ / ]: switch poses (reset)"
                font = mujoco.mjtFontScale.mjFONTSCALE_100
                overlays = [(font, mujoco.mjtGridPos.mjGRID_TOPRIGHT, *text)]
                if hint:
                    overlays.append((font, mujoco.mjtGridPos.mjGRID_BOTTOMLEFT, hint, None))
                v.set_texts(overlays)
                v.sync()
                time.sleep(0.01)
    except KeyboardInterrupt:
        pass
    # Let the viewer finish closing. Exiting while it still renders segfaults in glfw's exit handler.
    for t in threads:
        t.join(5)


if __name__ == "__main__":
    if len(sys.argv) >= 4 and sys.argv[1] == "--record":
        record(sys.argv[2], float(sys.argv[3]))
    elif sys.argv[1:2] == ["--demo"]:
        try:
            pose = int(sys.argv[2]) if len(sys.argv) > 2 else 1
            if not 1 <= pose <= len(DEMO_POSES):
                raise ValueError
        except ValueError:
            sys.exit(f"--demo pose number must be between 1 and {len(DEMO_POSES)}")
        live(demo_pose=pose - 1)
    elif sys.argv[1:2] == ["--hang"]:
        live(demo_pose=len(DEMO_POSES) - 1, hanging=True)
    elif sys.argv[1:2] == ["--manual"]:
        live(manual=True)
    else:
        live()
