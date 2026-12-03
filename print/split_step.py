"""Split the Fusion STEP assembly into one oriented print file per printed part.

Run:  BP_VERSION=v6 freecadcmd print/split_step.py      (from the project root)
In:   cad/"bp <version>*.step"  (e.g. "bp v5.step", "bp v6 - MG996R.step")
Out:  print/<version>/parts/step/*.step, .../parts/stl/*.stl, .../parts/parts.csv

Orientation: for each part, try putting each large flat face on the bed and keep the one
with the least overhang (>45 deg from vertical), then the most bed contact, then the lowest height.
Overrides for strength go in OVERRIDE (part name -> outward normal of the face to put down,
in the part's assembly frame).
"""
import csv, glob, math, os
import FreeCAD as App, Import, Mesh, MeshPart

ROOT = os.path.dirname(os.path.abspath(__file__))
VERSION = os.environ.get("BP_VERSION", "v6")
# Versions whose STEP name doesn't start with "bp <version>"
STEP_FILES = {"v6-ankle-roll-v2": "bp v6 - ankle - roll - mg996r v2.step",
              "v6-ankle-roll-v3": "bp v6 - ankle - roll - mg996r v3.step"}
(STEP,) = ([os.path.join(ROOT, "..", "cad", STEP_FILES[VERSION])] if VERSION in STEP_FILES
           else glob.glob(os.path.join(ROOT, "..", "cad", f"bp {VERSION}*.step")))
OUT = os.path.join(ROOT, VERSION, "parts")
# Replace a part with the X-mirror of another (name -> source name). v5: the right hip-roll mount still has the
# old tight servo pocket (23.0 mm vs 23.8 mm on the left, which passed the v4 fit test), so print the mirror of the left.
# v6: the right rear support ("Alligner") is stale in CAD: it lacks the 13.6 x 2.3 mm slot the left one has
# (the left is what was exported for printing), so print the mirror of the left.
MIRROR_FROM = {"v5": {"R_hiproll_servo_mount": "L_hiproll_servo_mount"},
               "v6": {"R_hiproll_rear_support": "L_hiproll_rear_support"}}.get(VERSION, {})

# Fusion label -> (print name, qty note). Left = -X side in CAD (the non-mirrored original).
NAMES_V5 = {
    "COMPOUND":    "base_plate",
    "COMPOUND001": "L_hiproll_servo_mount", "COMPOUND003": "R_hiproll_servo_mount",
    "COMPOUND002": "L_hiproll_rear_support", "COMPOUND004": "R_hiproll_rear_support",
    "SOLID":       "L_hip_casing",      "SOLID001":    "R_hip_casing",
    "COMPOUND006": "L_thigh_side",      "COMPOUND012": "R_thigh_side",
    "COMPOUND007": "L_thigh_yoke",      "COMPOUND013": "R_thigh_yoke",
    "COMPOUND009": "L_shank_side",      "COMPOUND015": "R_shank_side",
    "COMPOUND010": "L_shank_yoke",      "COMPOUND016": "R_shank_yoke",
    "Foot":        "L_foot_inner_bracket", "Foot(Mirror)":    "R_foot_inner_bracket",
    "Foot001":     "L_foot_outer_bracket", "Foot(Mirror)001": "R_foot_outer_bracket",
    "Foot002":     "L_foot_sole",       "Foot(Mirror)002": "R_foot_sole",
}
# v6 (MG996R hip-roll servos): one servo holder for both hip-roll servos replaces the two servo mounts.
NAMES_V6 = {
    "COMPOUND":    "hiproll_servo_holder",
    "COMPOUND003": "base_plate",
    "COMPOUND004": "L_hiproll_rear_support", "COMPOUND005": "R_hiproll_rear_support",
    "casing":      "L_hip_casing",      "SOLID":       "R_hip_casing",
    "COMPOUND007": "L_thigh_side",      "COMPOUND013": "R_thigh_side",
    "COMPOUND008": "L_thigh_yoke",      "COMPOUND014": "R_thigh_yoke",
    "COMPOUND010": "L_shank_side",      "COMPOUND016": "R_shank_side",
    "COMPOUND011": "L_shank_yoke",      "COMPOUND017": "R_shank_yoke",
    "Foot":        "L_foot_inner_bracket", "Foot(Mirror) (1)":    "R_foot_inner_bracket",
    "Foot001":     "L_foot_outer_bracket", "Foot(Mirror) (1)001": "R_foot_outer_bracket",
    "Foot002":     "L_foot_sole",       "Foot(Mirror) (1)002": "R_foot_sole",
}
# v6 ankle roll v2: the MG996R moves from hip roll to ankle roll. Hip roll is back to MG90S with one mount per side.
# The shank side now houses the MG996R (26.5 x 100 x 38.3 mm); the foot is one body (sole included).
NAMES_V6_AR2 = {
    "COMPOUND":    "base_plate",
    "COMPOUND001": "L_hiproll_servo_mount",  "COMPOUND003": "R_hiproll_servo_mount",
    "COMPOUND002": "L_hiproll_rear_support", "COMPOUND004": "R_hiproll_rear_support",
    "SOLID":       "L_hip_casing",      "SOLID001":    "R_hip_casing",
    "COMPOUND006": "L_thigh_side",      "COMPOUND012": "R_thigh_side",
    "COMPOUND007": "L_thigh_yoke",      "COMPOUND013": "R_thigh_yoke",
    "COMPOUND009": "L_shank_side",      "COMPOUND015": "R_shank_side",
    "COMPOUND010": "L_shank_yoke",      "COMPOUND016": "R_shank_yoke",
    "Foot":        "L_foot",            "Foot(Mirror)": "R_foot",
}
NAMES = {"v5": NAMES_V5, "v6": NAMES_V6, "v6-ankle-roll-v2": NAMES_V6_AR2,
         "v6-ankle-roll-v3": NAMES_V6_AR2}[VERSION]  # v3: same labels; shank sides 2.2 mm deeper, feet changed
NOT_PRINTED = {"Component39": "electronics placeholder (sim only)"} if VERSION == "v5" else {} if VERSION != "v6" else {
    # v6: a loose 3.3 x 1.1 x 10 mm sliver (26 mm3) in the left servo-ear screw notch of the holder. It touches the holder
    # only along two edges and has no mirror twin: a leftover of a cut. It is in "Servo Holder.stl" from the chat; not printed here.
    "COMPOUND001": "stray sliver in the servo holder's left screw notch (CAD leftover)"}
# Chosen after slicing every candidate in Orca (support grams, time) and checking load paths.
# Hip casing: lie on its outer face so layers run along the roll axis. Hip-roll torque twists the casing
# about that axis; standing it up would put that shear across layer lines. Same support (1.1 g) either way.
# Foot sole: flat on its floor face (the overhang heuristic tilted it 45 deg because of the rim).
OVERRIDE = {
    "L_hip_casing": App.Vector(-1, 0, 0), "R_hip_casing": App.Vector(1, 0, 0),
    "L_foot_sole": App.Vector(0, 1, 0),   "R_foot_sole": App.Vector(0, 1, 0),
}
# v6 ankle roll v2 shank side (MG996R housing + knee arm): lie it flat, servo opening down. The auto pick stood it up
# (100 mm tall on 520 mm2), with layers across the knee arm, which then breaks under bending at the knee. Flat, the layers run
# along the arm and the ankle-roll torque is in the layer plane. No supports: the pocket roof is a 21 mm bridge, plus a 3 mm ledge
# under the 16 mm disc on top. (Sliced: flat 78 min, standing 95 min; side-down needs support under the arm.)
if VERSION.startswith("v6-ankle-roll"):
    OVERRIDE.update({"L_shank_side": App.Vector(0, 0, -1), "R_shank_side": App.Vector(0, 0, -1)})
CAND_DIR = os.environ.get("CAND_DIR")  # if set: also write every candidate orientation here, for slicer scoring

OVERHANG_COS = math.cos(math.radians(45))

def tri_mesh(shape, tol=0.05):
    return MeshPart.meshFromShape(Shape=shape, LinearDeflection=tol, AngularDeflection=0.3)

def evaluate(shape, down):
    s = shape.copy()
    s.rotate(App.Vector(0, 0, 0), *axis_angle(down))
    bb = s.BoundBox
    s.translate(App.Vector(-bb.Center.x, -bb.Center.y, -bb.ZMin))
    zmin = 0.0
    contact = sum(f.Area for f in s.Faces
                  if f.Surface.__class__.__name__ == "Plane"
                  and f.normalAt(0, 0).z < -0.999 and abs(f.BoundBox.ZMin) < 0.05)
    m = tri_mesh(s, 0.1)
    over = 0.0
    for facet in m.Facets:
        n = facet.Normal
        cz = sum(p[2] for p in facet.Points) / 3
        if n.z < -OVERHANG_COS and cz > zmin + 0.3:
            over += facet.Area
    return s, over, contact, s.BoundBox.ZLength

def axis_angle(down):
    """Rotation (axis, degrees) taking vector `down` to -Z."""
    r = App.Rotation(down, App.Vector(0, 0, -1))
    return r.Axis, math.degrees(r.Angle)

def candidates(shape):
    by_n = {}
    for f in shape.Faces:
        if f.Surface.__class__.__name__ != "Plane":
            continue
        n = f.normalAt(0, 0)
        key = (round(n.x, 3), round(n.y, 3), round(n.z, 3))
        by_n[key] = by_n.get(key, 0) + f.Area
    top = sorted(by_n.items(), key=lambda kv: -kv[1])[:10]
    return [App.Vector(*k) for k, _ in top]

def main():
    for d in ("step", "stl"):
        os.makedirs(os.path.join(OUT, d), exist_ok=True)
    doc = App.newDocument("bp")
    Import.insert(STEP, doc.Name)
    rows = []
    shapes = {}
    for o in doc.Objects:
        if o.TypeId == "Part::Feature" and o.Shape.Solids and o.Label in NAMES:
            s = o.Shape.copy(); s.Placement = o.getGlobalPlacement(); shapes[NAMES[o.Label]] = (o.Label, s)
    for name, src in MIRROR_FROM.items():
        label, s = shapes[src]
        shapes[name] = (f"mirror of {label}", s.mirror(App.Vector(0, 0, 0), App.Vector(1, 0, 0)))
    assert len(shapes) == len(NAMES), f"missing bodies: {set(NAMES.values()) - set(shapes)}"
    for name, (label, shape) in shapes.items():
        cands = [OVERRIDE[name]] if name in OVERRIDE else candidates(shape)
        best = None
        for i, n in enumerate(cands):
            s, over, contact, h = evaluate(shape, n)
            if CAND_DIR and not name.startswith("R_"):
                os.makedirs(CAND_DIR, exist_ok=True)
                Mesh.Mesh(tri_mesh(s, 0.05)).write(os.path.join(CAND_DIR, f"{name}__{i}.stl"))
                with open(os.path.join(CAND_DIR, "candidates.csv"), "a") as f:
                    f.write(f"{name},{i},{n.x:.3f},{n.y:.3f},{n.z:.3f},{over:.0f},{contact:.0f},{h:.1f}\n")
            score = (round(over, 0), -round(contact, 0), round(h, 1))
            if best is None or score < best[0]:
                best = (score, s, over, contact, h, n)
        _, s, over, contact, h, n = best
        s.exportStep(os.path.join(OUT, "step", name + ".step"))
        Mesh.Mesh(tri_mesh(s, 0.02)).write(os.path.join(OUT, "stl", name + ".stl"))
        bb = s.BoundBox
        rows.append(dict(part=name, fusion_label=label,
                         size_xyz_mm=f"{bb.XLength:.1f} x {bb.YLength:.1f} x {bb.ZLength:.1f}",
                         volume_cm3=f"{s.Volume/1000:.2f}", bed_contact_mm2=f"{contact:.0f}",
                         overhang_mm2=f"{over:.0f}",
                         down_normal_cad=f"({n.x:.2f},{n.y:.2f},{n.z:.2f})"))
        print(rows[-1])
    rows.sort(key=lambda r: r["part"])
    with open(os.path.join(OUT, "parts.csv"), "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader(); w.writerows(rows)
    print(f"{len(rows)} parts written; skipped: {NOT_PRINTED}")

main()
