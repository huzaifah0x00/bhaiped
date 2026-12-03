"""Export the CAD assembly as visual meshes for the MuJoCo model (physics.py): one STL per body and material.

Run:  freecadcmd sim/cad_to_meshes.py          (from firmware/)
In:   ../cad/"bp v6 - ankle - roll - mg996r v3.step"  (Fusion export, zero pose: legs straight, all joints 0)
Out:  sim/meshes/<body>_<material>.stl, e.g. LEFT_thigh_print.stl. Bodies are physics.py's: pelvis, {LEFT,RIGHT}_roll,
      _thigh, _shank, _foot. Materials: print (printed parts), servo (servo bodies), horn (servo horns / arms).

Coordinates: view frame (mass.to_view: x forward = long end of the feet, y left, z up, origin between the hip pitch
axes), in mm, relative to the body's origin, which sits on its joint axis: hip (0, +-HIP_Y, 0), knee 59.625 mm and
ankle roll 134.125 mm below the hip. So physics.py loads them with scale 0.001 and no offset.

Every solid in the STEP must be listed in BODY (or SKIP): an unknown part stops the script. The split was checked by
which parts touch (FreeCAD distToShape): every contact between parts of different bodies is at a joint (servo body /
its horn, the rear support / hip casing pivot, the shank side / foot pivot).
"""
import os
import sys

import FreeCAD as App
import Import
import Mesh
import MeshPart

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from fk import CAD_STEP, DH, HIP_Y  # noqa: E402
from mass import HIP_Y as CAD_HIP_Y, HIP_Z as CAD_HIP_Z  # noqa: E402

STEP = os.path.join(HERE, "..", "..", "cad", CAD_STEP)
OUT = os.path.join(HERE, "meshes")
THIGH, SHANK = abs(DH[2][0]), abs(DH[3][0])
# Tessellation: ~0.15 mm chord error, 0.5 rad angle; then parts above a triangle budget (servos and horns: splines,
# lettering, screw threads) are decimated down to it. MuJoCo renders a few thousand triangles per body easily.
LINEAR, ANGULAR = 0.15, 0.5
BUDGET = {"servo": 2500, "horn": 600, "print": 4000}  # triangles per part
SMALL_BUDGET = 200  # parts under 1 cm3 that are not horns: the MG996R spline, ear inserts, cable

# Fusion label -> (body, material). Left leg = CAD -x. The right leg uses the "(Mirror)" copies.
BODY = {
    # pelvis: base plate, L/R hip-roll servo mounts, L/R rear supports, both hip-roll MG90S
    "COMPOUND": ("pelvis", "print"), "COMPOUND001": ("pelvis", "print"), "COMPOUND003": ("pelvis", "print"),
    "COMPOUND002": ("pelvis", "print"), "COMPOUND004": ("pelvis", "print"),
    "Tower Pro MG90S Micro servo": ("pelvis", "servo"), "Tower Pro MG90S Micro servo(Mirror) (1)": ("pelvis", "servo"),
}
LEG = {  # left label, right label, link, material
    "hip roll horn": ("Four directed shoulder", "Four directed shoulder(Mirror)", "roll", "horn"),
    "hip casing": ("SOLID", "SOLID001", "roll", "print"),
    "hip pitch MG90S": ("Tower Pro MG90S Micro servo001", "Tower Pro MG90S Micro servo(Mirror)", "roll", "servo"),
    "hip pitch horn": ("Bidirectional shoulder", "Bidirectional shoulder(Mirror)", "thigh", "horn"),
    "thigh side": ("COMPOUND006", "COMPOUND012", "thigh", "print"),
    "thigh yoke": ("COMPOUND007", "COMPOUND013", "thigh", "print"),
    "knee MG90S": ("Tower Pro MG90S Micro servo002", "Tower Pro MG90S Micro servo(Mirror)001", "thigh", "servo"),
    "knee horn": ("Bidirectional shoulder001", "Bidirectional shoulder(Mirror)001", "shank", "horn"),
    "shank side": ("COMPOUND009", "COMPOUND015", "shank", "print"),
    "shank yoke": ("COMPOUND010", "COMPOUND016", "shank", "print"),
    "MG996R output arm": ("mg996_arm_2pad", "mg996_arm_2pad(Mirror)", "foot", "horn"),
    "foot": ("Foot", "Foot(Mirror)", "foot", "print"),
}
for left, right, link, mat in LEG.values():
    BODY[left] = (f"LEFT_{link}", mat)
    BODY[right] = (f"RIGHT_{link}", mat)
# Ankle-roll MG996R, housed in the shank side: body, spline, ear inserts, cable. (The 6 mm spline really turns with
# the foot; it stays with the servo here.) Left: mg996R_v2, mg996R_v001..010; right: mg996R_v2(Mirror), ...(Mirror)001..010.
for n in ["", *(f"{i:03d}" for i in range(1, 11))]:
    BODY[f"mg996R_v{n or '2'}"] = ("LEFT_shank", "servo")
    BODY[f"mg996R_v2(Mirror){n}"] = ("RIGHT_shank", "servo")
SKIP = {}  # label -> reason, for solids that belong to no body


def origin(body):
    """Body origin in the view frame, mm."""
    if body == "pelvis":
        return 0.0, 0.0, 0.0
    side, link = body.split("_")
    y = HIP_Y if side == "LEFT" else -HIP_Y
    return 0.0, y, {"roll": 0.0, "thigh": 0.0, "shank": -THIGH, "foot": -THIGH - SHANK}[link]


def cad_to_body(body):
    """Matrix: CAD point -> view frame (x = z - HIP_Z, y = -x, z = HIP_Y - y), minus the body origin. A rotation."""
    ox, oy, oz = origin(body)
    m = App.Matrix()
    m.A11, m.A12, m.A13, m.A14 = 0, 0, 1, -CAD_HIP_Z - ox
    m.A21, m.A22, m.A23, m.A24 = -1, 0, 0, -oy
    m.A31, m.A32, m.A33, m.A34 = 0, -1, 0, CAD_HIP_Y - oz
    return m


def main():
    doc = App.newDocument("bp")
    Import.insert(STEP, doc.Name)
    groups, unknown = {}, []
    for o in doc.Objects:
        if o.TypeId != "Part::Feature" or not o.Shape.Solids or o.Shape.Volume < 1e-3:
            continue
        if o.Label in SKIP:
            print(f"skip {o.Label}: {SKIP[o.Label]}")
            continue
        if o.Label not in BODY:
            unknown.append(o.Label)
            continue
        s = o.Shape.copy()  # local coordinates -> assembly
        s.Placement = o.getGlobalPlacement().multiply(o.Placement.inverse()).multiply(s.Placement)
        groups.setdefault(BODY[o.Label], []).append((o.Label, s))
    if unknown:
        sys.exit(f"cad_to_meshes: parts that fit no body (add them to BODY or SKIP): {unknown}")
    missing = set(BODY) - {lab for g in groups.values() for lab, _ in g}
    if missing:
        sys.exit(f"cad_to_meshes: parts listed in BODY but not in the STEP: {sorted(missing)}")
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith(".stl"):
            os.remove(os.path.join(OUT, f))
    for (body, mat), parts in sorted(groups.items()):
        mesh = Mesh.Mesh()
        for label, s in parts:
            m = MeshPart.meshFromShape(Shape=s, LinearDeflection=LINEAR, AngularDeflection=ANGULAR)
            budget = SMALL_BUDGET if s.Volume < 1000 and mat != "horn" else BUDGET[mat]
            if m.CountFacets > budget:
                m.decimate(budget)
            mesh.addMesh(m)
        mesh.transform(cad_to_body(body))
        path = os.path.join(OUT, f"{body}_{mat}.stl")
        mesh.write(path)
        bb = mesh.BoundBox
        print(f"{body:12s} {mat:5s} {len(parts):2d} parts {mesh.CountFacets:6d} tris  "
              f"x[{bb.XMin:6.1f},{bb.XMax:6.1f}] y[{bb.YMin:6.1f},{bb.YMax:6.1f}] z[{bb.ZMin:6.1f},{bb.ZMax:6.1f}] mm")
    print(f"wrote {len(groups)} meshes to {OUT}")


main()
