#!/usr/bin/env python3
"""Stage the shared simulator scenes and meshes for the browser."""
import json
import shutil
import sys
from pathlib import Path
from xml.etree import ElementTree as ET

web_app = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(web_app.parent / 'firmware' / 'sim'))
import physics

dest = web_app / 'public' / 'model'
dest.mkdir(parents=True, exist_ok=True)
floor = physics.build_xml(mesh_dir='')
meshes = sorted(mesh.get('file') for mesh in ET.fromstring(floor).findall('./asset/mesh'))
for name in meshes:
    shutil.copy2(physics.MESH_DIR / name, dest / name)
(dest / 'floor.xml').write_text(floor)
(dest / 'stand.xml').write_text(physics.build_xml(hanging=True, mesh_dir=''))
(dest / 'meshes.json').write_text(json.dumps(meshes))
print(f'Prepared both shared MuJoCo scenes and {len(meshes)} CAD meshes')
