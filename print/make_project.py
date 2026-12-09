#!/usr/bin/env python3
"""Build ONE Orca project with every print plate for a CAD version: print/<v>/bhaiped_<v>.3mf
(sliced; G-code for each plate is inside), plus print/<v>/stats.json.

Settings: orca/settings/ = flattened copies of the Orca presets (printer host/API key removed):
  printer "Creality Ender-3 V3 SE 0.4 nozzle - 2", process "0.20mm Bhai-ped @Creality Ender3V3SE 0.4",
  filament "Creality Generic PLA @Ender-3V3-all - Bhai-ped 60C".
Run: python3 print/make_project.py v6      (parts from print/<v>/parts, made by split_step.py)
"""
import json, os, subprocess, sys, tempfile, zipfile, shutil

HERE = os.path.dirname(os.path.abspath(__file__))
VERSION = sys.argv[1] if len(sys.argv) > 1 else "v6"
PROJECT = f"bhaiped_{VERSION}.3mf"
VDIR = os.path.join(HERE, VERSION)
LEG = ["hiproll_servo_mount", "hiproll_rear_support", "thigh_yoke", "thigh_side",
       "shank_yoke", "shank_side", "foot_inner_bracket", "foot_outer_bracket"]
ALL_PLATES = {  # plate name -> parts (print/<v>/parts/stl/<part>.stl); Orca arranges each plate
    "v4": {
        "01 fit test":  ["L_hip_casing", "L_thigh_yoke", "L_hiproll_servo_mount"],
        "02 left leg":  ["L_thigh_side", "L_shank_side", "L_shank_yoke", "L_foot_inner_bracket",
                         "L_foot_outer_bracket", "L_foot_sole", "L_hiproll_rear_support"],
        "03 right hip": ["R_hip_casing", "R_thigh_yoke", "R_hiproll_servo_mount"],
        "04 right leg": ["R_thigh_side", "R_shank_side", "R_shank_yoke", "R_foot_inner_bracket",
                         "R_foot_outer_bracket", "R_foot_sole", "R_hiproll_rear_support"],
        "05 base":      ["base_plate"],
    },
    # The v5 assembly reuses the v4 left hip casing.
    "v5": {
        "01 left leg":  ["L_" + p for p in LEG],
        "02 right leg": ["R_hip_casing"] + ["R_" + p for p in LEG],
        "03 soles":     ["L_foot_sole", "R_foot_sole"],
        "04 base":      ["base_plate"],
        "05 L hip casing (spare)": ["L_hip_casing"],
    },
    # v6 (MG996R hip-roll servos): ONLY the parts that differ from v5. Unchanged, reuse the v5 prints: thigh yokes, shank yokes.
    "v6": {
        "01 hip MG996R": ["hiproll_servo_holder", "L_hiproll_rear_support", "R_hiproll_rear_support",
                          "L_hip_casing", "R_hip_casing"],
        "02 feet":       ["L_foot_inner_bracket", "L_foot_outer_bracket", "R_foot_inner_bracket", "R_foot_outer_bracket"],
        "03 soles TPU":  ["L_foot_sole", "R_foot_sole"],
        "04 base":       ["base_plate"],
        "05 leg sides (0.3 mm change)": ["L_thigh_side", "R_thigh_side", "L_shank_side", "R_shank_side"],
    },
    "v6-ankle-roll-v2": {
        # Print the shanks separately to monitor the 21 mm servo-pocket bridges.
        "01 overnight": ["base_plate", "L_foot", "R_foot", "L_hiproll_servo_mount", "R_hiproll_servo_mount",
                         "L_hiproll_rear_support", "R_hiproll_rear_support", "L_hip_casing", "R_hip_casing",
                         "L_thigh_side", "R_thigh_side", "L_thigh_yoke", "R_thigh_yoke", "L_shank_yoke", "R_shank_yoke"],
        "02 shanks MG996R (watch)": ["L_shank_side", "R_shank_side"],
    },
    "v6-ankle-roll-v3": {
        "01 overnight": ["base_plate", "L_foot", "R_foot", "L_hiproll_servo_mount", "R_hiproll_servo_mount",
                         "L_hiproll_rear_support", "R_hiproll_rear_support", "L_hip_casing", "R_hip_casing",
                         "L_thigh_side", "R_thigh_side", "L_thigh_yoke", "R_thigh_yoke", "L_shank_yoke", "R_shank_yoke"],
        "02 shanks MG996R (watch)": ["L_shank_side", "R_shank_side"],
    },
}
TPU_PLATES = {"v6": ["03 soles TPU"]}.get(VERSION, [])
PLATES = ALL_PLATES[VERSION]
# Add snug supports under the ankle-ear overhangs after arranging because Orca cannot arrange these plates with supports enabled.
SUPPORTED = {"enable_support": "1", "support_type": "normal(auto)", "support_style": "snug"}
SUPPORT_PARTS = ["L_foot", "R_foot"] if VERSION.startswith("v6-ankle-roll") else []
FILAMENT = {"v6-ankle-roll-v3": "petg_filament.json"}.get(VERSION, "filament.json")
PROCESS_OVERRIDES = {
    # Slower PETG fill and bridges improve first-layer adhesion and reduce pocket sag.
    # A full layer of support clearance keeps the foot supports removable.
    "v6-ankle-roll-v3": {"initial_layer_infill_speed": "30", "bridge_speed": "30", "support_top_z_distance": "0.2"},
}.get(VERSION, {})
FILAMENT_OVERRIDES = {
    # Leave hotend flow headroom and give the small ankle-ear layers more time to cool.
    "v6-ankle-roll-v3": {"filament_max_volumetric_speed": ["6"], "slow_down_layer_time": ["15"]},
}.get(VERSION, {})

def fix_names(src, dst):
    """The assemble list names objects "assemble_N"; give each object its part's name instead."""
    import re
    zin = zipfile.ZipFile(src)
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "Metadata/model_settings.config":
                txt = data.decode()
                def rename(m):
                    block = m.group(0)
                    src_file = re.search(r'key="source_file" value="([^"]+)\.stl"', block)
                    if not src_file:
                        return block
                    block = re.sub(r'(<metadata key="name" value=")[^"]*(")', r"\g<1>" + src_file.group(1) + r"\2", block, count=1)
                    if src_file.group(1) in SUPPORT_PARTS:
                        extra = "".join(f'\n    <metadata key="{k}" value="{v}"/>' for k, v in SUPPORTED.items() if f'key="{k}"' not in block)
                        block = re.sub(r'(<metadata key="extruder" value="\d+"/>)', r"\g<1>" + extra, block, count=1)
                        assert extra in block, "no extruder line in " + src_file.group(1)
                    return block
                txt = re.sub(r'<object id="\d+".*?</object>', rename, txt, flags=re.S)
                data = txt.encode()
            zout.writestr(item, data)

def main():
    if os.path.exists(os.path.join(VDIR, PROJECT)) and "--force" not in sys.argv:
        raise SystemExit(f"print/{VERSION}/{PROJECT} exists and may have edits made in Orca. "
                         "Rebuilding replaces it; pass --force to do that anyway.")
    S = os.path.join(HERE, "orca", "settings")
    tmp = tempfile.mkdtemp()
    asm = {"plates": [{
        "plate_name": name, "need_arrange": True,
        "plate_params": {"print_sequence": "by object"} if name in TPU_PLATES else {},
        "objects": [{"path": os.path.join(VDIR, "parts", "stl", p + ".stl"), "count": 1, "filaments": [1],
                     "assemble_index": [i], "pos_x": [0.0], "pos_y": [0.0], "pos_z": [0.0],
                     "print_params": {}, "height_ranges": []} for i, p in enumerate(parts)]}
        for name, parts in PLATES.items()]}
    json.dump(asm, open(os.path.join(tmp, "plates.json"), "w"), indent=1)
    process = os.path.join(S, "process.json")
    if PROCESS_OVERRIDES:
        proc = json.load(open(process)); proc.update(PROCESS_OVERRIDES)
        process = os.path.join(tmp, "process.json"); json.dump(proc, open(process, "w"), indent=1)
    filament = os.path.join(S, FILAMENT)
    if FILAMENT_OVERRIDES:
        fil = json.load(open(filament)); fil.update(FILAMENT_OVERRIDES)
        filament = os.path.join(tmp, "filament.json"); json.dump(fil, open(filament, "w"), indent=1)
    cmd = ["orca-slicer", "--load-settings", f"{S}/machine.json;{process}",
           "--load-filaments", filament, "--load-assemble-list", os.path.join(tmp, "plates.json"),
           "--allow-rotations", "--slice", "0", "--export-statistics", "--export-3mf", PROJECT, "--outputdir", tmp]
    if SUPPORT_PARTS:   # arrange only, then add the support settings and slice the arranged project
        cmd = [c for c in cmd if c not in ("--slice", "0", "--export-statistics")]
    r = subprocess.run(cmd, cwd=tmp, capture_output=True, text=True)
    if not os.path.exists(os.path.join(tmp, PROJECT)):
        raise SystemExit(r.stdout[-4000:] + r.stderr[-4000:] + open(os.path.join(tmp, "result.json")).read())
    if SUPPORT_PARTS:
        arranged = os.path.join(tmp, "arranged.3mf"); fix_names(os.path.join(tmp, PROJECT), arranged)
        tmp2 = os.path.join(tmp, "sliced"); os.makedirs(tmp2)
        r = subprocess.run(["orca-slicer", "--load-settings", f"{S}/machine.json;{process}", "--load-filaments", filament,
                            "--slice", "0", "--export-statistics", "--export-3mf", PROJECT, "--outputdir", tmp2, arranged],
                           cwd=tmp2, capture_output=True, text=True)
        if not os.path.exists(os.path.join(tmp2, PROJECT)):
            raise SystemExit(r.stdout[-4000:] + r.stderr[-4000:] + open(os.path.join(tmp2, "result.json")).read())
        shutil.copy(os.path.join(tmp2, PROJECT), os.path.join(VDIR, PROJECT))
    else:
        fix_names(os.path.join(tmp, PROJECT), os.path.join(VDIR, PROJECT))
    z = zipfile.ZipFile(os.path.join(VDIR, PROJECT))
    stats, total_t, total_g = {}, 0, 0
    for i, (name, parts) in enumerate(PLATES.items(), 1):
        if f"Metadata/plate_{i}.gcode" not in z.namelist():
            raise SystemExit(f"plate {i} ({name}) was not sliced")
        s = json.loads(z.read(f"Metadata/plate_{i}.statistics.json"))
        n_obj = len(s["objects"]); s = s["summary"]; f = s["filaments"][0]
        if n_obj != len(parts):
            raise SystemExit(f"plate {i} ({name}): {n_obj} of {len(parts)} parts fit")
        stats[name] = dict(hours=round(s["time"] / 3600, 2), grams=round(f["weight"], 1),
                           support_g=round(f["support"]["weight"], 2), parts=parts)
        total_t += s["time"]; total_g += f["weight"]
        print(f"{name}: {s['time']/3600:.1f} h, {f['weight']:.0f} g, support {f['support']['weight']:.1f} g")
    if len(z.namelist()) and f"Metadata/plate_{len(PLATES)+1}.gcode" in z.namelist():
        raise SystemExit("Orca spilled parts onto an extra plate")
    json.dump(stats, open(os.path.join(VDIR, "stats.json"), "w"), indent=1)
    print(f"total: {total_t/3600:.1f} h, {total_g:.0f} g -> print/{VERSION}/{PROJECT}")
    shutil.rmtree(tmp)

main()
