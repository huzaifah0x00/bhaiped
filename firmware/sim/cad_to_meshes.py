"""Export the v7 assembly and clearance-revised hip links into the shared MuJoCo model.

Run from the firmware directory with FreeCAD: freecadcmd sim/cad_to_meshes.py
"""
from pathlib import Path
import xml.etree.ElementTree as ET

import FreeCAD as App
import Import
import Mesh
import MeshPart
import Part

here = Path(__file__).resolve().parent
cad = here.parents[1] / "cad" / "bp v7"
out = here / "meshes"
out.mkdir(exist_ok=True)
doc = App.newDocument()
Import.insert(str(cad / 'Robot Assembly.STEP'), doc.Name)
parts = {}
for obj in doc.Objects:
    if obj.TypeId == 'Part::Feature':
        shape = obj.Shape.copy()
        shape.Placement = obj.getGlobalPlacement().multiply(obj.Placement.inverse()).multiply(shape.Placement)
        parts[int(obj.Name.removeprefix('Part__Feature') or 0)] = shape

# The clearance revision uses the same local coordinates as the original thigh link.
replacement = Part.read(str(cad / "hip_ankle_link_pitch_clearance.step"))
if not replacement.isValid() or len(replacement.Solids) != 1:
    raise ValueError("Expected one valid solid in the revised hip link")
for number in (55, 57):
    obj = doc.getObject(f"Part__Feature{number:03d}")
    updated = replacement.copy()
    updated.Placement = obj.getGlobalPlacement().multiply(updated.Placement)
    parts[number] = updated


def vector(p):
    return App.Vector(-p.z, -p.x, p.y)

def fmt(values, scale=1):
    return ' '.join(f'{v * scale:.8g}' if abs(v * scale) > 1e-10 else '0' for v in values)

def shaft(number):
    cylinder = next(f.Surface for f in parts[number].Faces
                    if isinstance(f.Surface, Part.Cylinder) and abs(f.Surface.Radius - 3) < 1e-5)
    return cylinder.Center, cylinder.Axis

# The solid ranges contain one MG996R case, shaft, inserts, and cable per motor.
groups = {
    'pelvis': {'print': [1, 14, 108], 'servo': [*range(3, 14), *range(96, 107)]},
    'RIGHT_roll': {'print': [0], 'servo': range(15, 26), 'horn': [2]},
    'RIGHT_thigh': {'print': [27, 55], 'servo': range(29, 40), 'horn': [26]},
    'RIGHT_shank': {'print': [40, 54], 'servo': range(41, 52), 'horn': [28]},
    'RIGHT_foot': {'print': [53], 'horn': [52]},
    'LEFT_roll': {'print': [109], 'servo': range(85, 96), 'horn': [107]},
    'LEFT_thigh': {'print': [83, 57], 'servo': range(71, 82), 'horn': [84]},
    'LEFT_shank': {'print': [70, 56], 'servo': range(59, 70), 'horn': [82]},
    'LEFT_foot': {'print': [110], 'horn': [58]},
}
assert sorted(i for materials in groups.values() for ids in materials.values() for i in ids) == sorted(parts)
relative = {}
axes = {}
soles = {}
origins = {'pelvis': App.Vector(0, -25.45, 0)}
for side, shafts, foot in [('LEFT', [97, 86, 72, 60], 110), ('RIGHT', [4, 16, 30, 42], 53)]:
    parent = 'pelvis'
    for link, number in zip(('roll', 'thigh', 'shank', 'foot'), shafts):
        name = f'{side}_{link}'
        origin, direction = shaft(number)
        origins[name] = origin
        relative[name] = vector(origin - origins[parent])
        direction = vector(direction)
        if (link in ('roll', 'foot') and direction.x * (-1 if side == 'LEFT' else 1) < 0
                or link in ('thigh', 'shank') and direction.y < 0):
            direction = -direction
        axes[name] = direction
        parent = name
    face = max(parts[foot].Faces, key=lambda f: f.Area)
    up = -vector(face.normalAt(0, 0))
    x = vector(shaft(shafts[-1])[1])
    x = (x - up * x.dot(up)).normalize()
    if x.x < 0:
        x = -x
    y = up.cross(x)
    centre = vector(face.CenterOfMass - origins[parent])
    soles[side] = (centre, x, y, up)

transform = App.Matrix()
transform.A11, transform.A12, transform.A13 = 0, 0, -1
transform.A21, transform.A22, transform.A23 = -1, 0, 0
transform.A31, transform.A32, transform.A33 = 0, 1, 0
inertials = {}
for body, materials in groups.items():
    offset = -vector(origins[body])
    transform.A14, transform.A24, transform.A34 = offset
    weights = []
    for kind, ids in materials.items():
        mesh = Mesh.Mesh()
        volume = sum(parts[i].Volume for i in ids)
        for i in ids:
            s = parts[i]
            piece = MeshPart.meshFromShape(Shape=s, LinearDeflection=0.15, AngularDeflection=0.5)
            budget = 200 if s.Volume < 1000 and kind == 'servo' else {'print': 4000, 'servo': 2500, 'horn': 600}[kind]
            if piece.CountFacets > budget:
                piece.decimate(budget)
            mesh.addMesh(piece)
            mass = (0.11 if body == 'pelvis' else 0.055) * s.Volume / volume if kind == 'servo' else s.Volume * (9e-7 if kind == 'print' else 1.2e-6)
            weights.append((mass, vector(s.CenterOfMass - origins[body]) * 0.001))
        mesh.transform(transform)
        filename = f'{body}_{kind}.stl'
        mesh.write(str(out / filename))
    total = sum(m for m, _ in weights)
    center = sum((p * m for m, p in weights), App.Vector()) / total
    inertia = [total * 1e-5] * 3 + [0.0] * 3
    for m, point in weights:
        x, y, z = point - center
        for index, term in enumerate((y*y+z*z, x*x+z*z, x*x+y*y, -x*y, -x*z, -y*z)):
            inertia[index] += m * term
    inertials[body] = {'mass': f'{total:.8g}', 'pos': fmt(center), 'fullinertia': fmt(inertia)}

path = here / "model.xml"
xml = ET.parse(path, parser=ET.XMLParser(target=ET.TreeBuilder(insert_comments=True)))
pelvis = xml.find('./worldbody/body[@name="pelvis"]')
low = min(vector(origins[f"{side}_foot"] - origins["pelvis"]).z + centre.z
          - 55 * abs(x.z) - 30 * abs(y.z) for side, (centre, x, y, _) in soles.items())
pelvis.set("pos", fmt((0, 0, -low + 2), .001))
for name in groups:
    body = xml.find(f'.//body[@name="{name}"]')
    body.find("inertial").attrib = inertials[name]
    if name != "pelvis":
        body.set("pos", fmt(relative[name], .001))
        body.find("joint").set("axis", fmt(axes[name]))
    if name.endswith("_foot"):
        side = name.split("_")[0]
        centre, x, y, up = soles[side]
        sole = body.find(f'geom[@name="{side}_sole"]')
        sole.set("pos", fmt(centre + up * 1.5, .001))
        sole.set("xyaxes", fmt((*x, *y)))
        site = body.find("site")
        site.set("pos", fmt(centre, .001))
        site.set("xyaxes", sole.get("xyaxes"))
path.write_text(ET.tostring(xml.getroot(), encoding="unicode") + "\n")
print(f"Updated {len(groups)} bodies and their CAD meshes")
