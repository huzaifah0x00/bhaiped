"""Add the TPU preset as filament 2 to an Orca project and assign objects to it (in place; other zip entries copied byte for byte).
Usage: python3 orca/add_tpu.py <project.3mf> <tpu_project_settings.json> <object name> [<object name> ...]
tpu_project_settings.json: the project_settings.config of any project saved with only the TPU preset (= the flattened preset)."""
import json, re, sys, zipfile, shutil, os
src, tpu_path, names = sys.argv[1], sys.argv[2], sys.argv[3:]
HERE = os.path.dirname(os.path.abspath(__file__))
FIL_KEYS = set(json.load(open(os.path.join(HERE, 'settings', 'filament.json'))))      # every filament option
TPU_OBJ = {  # TPU process ("0.20mm TPU @Creality Ender3V3SE 0.4") speeds, applied per object; no brim (TPU sticks, brims don't peel)
    'outer_wall_speed': '20', 'inner_wall_speed': '25', 'sparse_infill_speed': '30', 'internal_solid_infill_speed': '25',
    'top_surface_speed': '20', 'gap_infill_speed': '15', 'initial_layer_speed': '15', 'initial_layer_infill_speed': '20',
    'bridge_speed': '15', 'brim_type': 'no_brim'}   # note: Orca ignores the two initial_layer_* keys per object (global-only)
z = zipfile.ZipFile(src)
u = json.loads(z.read('Metadata/project_settings.config')); t = json.load(open(tpu_path))
if len(u['filament_settings_id']) != 1: sys.exit(f"expected 1 filament, found {u['filament_settings_id']}")
grown = []
for k, v in list(u.items()):
    if isinstance(v, list) and len(v) == 1 and (k in FIL_KEYS or k.startswith('filament_')):
        tv = t.get(k); u[k] = v + ([tv[0]] if isinstance(tv, list) and len(tv) == 1 else v); grown.append(k)
u['filament_self_index'] = ['1', '2']
for k in ('filament_map', 'filament_map_2', 'filament_nozzle_map'):
    if k in u: u[k] = ['1', '1']
u['filament_settings_id'] = [u['filament_settings_id'][0], t['filament_settings_id'][0]]
u['filament_colour'] = [u['filament_colour'][0], '#3D3D3D']; u['filament_multi_colour'] = list(u['filament_colour'])
u['flush_volumes_matrix'] = ['0', '140', '140', '0']
d = u['different_settings_to_system']; u['different_settings_to_system'] = d[:2] + [''] + d[2:]
if 'inherits_group' in u: g = u['inherits_group']; u['inherits_group'] = g[:2] + [''] + g[2:]   # one entry per preset
m = z.read('Metadata/model_settings.config').decode()
done = []
def obj(mt):
    block = mt.group(0); nm = re.search(r'<metadata key="name" value="([^"]+)"/>', block).group(1)
    if nm not in names: return block
    block = block.replace('<metadata key="extruder" value="1"/>', '<metadata key="extruder" value="2"/>', 1)
    extra = ''.join(f'\n    <metadata key="{k}" value="{v}"/>' for k, v in TPU_OBJ.items() if f'key="{k}"' not in block)
    block = block.replace('<metadata key="extruder" value="2"/>', '<metadata key="extruder" value="2"/>' + extra, 1)
    done.append(nm); return block
m = re.sub(r'<object id="\d+"[^>]*>.*?</object>', obj, m, flags=re.S)
m = m.replace('<metadata key="filament_maps" value="1"/>', '<metadata key="filament_maps" value="1 1"/>')
if sorted(done) != sorted(names): sys.exit(f'objects not found: {set(names) - set(done)}')
tmp = src + '.tmp'
with zipfile.ZipFile(tmp, 'w') as out:
    for info in z.infolist():
        data = z.read(info.filename)
        if info.filename == 'Metadata/project_settings.config': data = json.dumps(u, indent=4).encode()
        elif info.filename == 'Metadata/model_settings.config': data = m.encode()
        out.writestr(info, data)
z.close(); shutil.move(tmp, src)
print(f'{src}: filament 2 = {t["filament_settings_id"][0]} ({len(grown)} per-filament keys), assigned: {done}')
