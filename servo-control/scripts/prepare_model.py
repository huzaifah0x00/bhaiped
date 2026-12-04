#!/usr/bin/env python3
"""Export the current desktop MuJoCo model and meshes for the browser."""
import json
import shutil
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[2]
sim = root / 'firmware' / 'sim'
sys.path.insert(0, str(sim))
import physics

dest = Path(__file__).resolve().parents[1] / 'public' / 'model'
dest.mkdir(parents=True, exist_ok=True)
meshes = sorted((sim / 'meshes').glob('*.stl'))
if not meshes:
    raise SystemExit('No simulator CAD meshes found in firmware/sim/meshes')
for mesh in meshes:
    shutil.copy2(mesh, dest / mesh.name)
for name, hanging in [('floor', False), ('stand', True)]:
    xml = physics.build_xml(hanging=hanging).replace(f'meshdir="{physics.MESH_DIR}"', 'meshdir=""')
    (dest / f'{name}.xml').write_text(xml)
(dest / 'meshes.json').write_text(json.dumps([p.name for p in meshes]))
print(f'Prepared {len(meshes)} CAD meshes and both MuJoCo scenes')
