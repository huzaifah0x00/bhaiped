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
    # v5: the v4 left hip casing (printed in the v4 fit test, fits) is reused: v5 only widened its horn-screw
    # holes. The soles are on their own plate (they were taken off the left-leg plate in Orca on 2026-11-22).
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
    # v6 ankle roll v2 (MG996R on the ankle-roll joints, MG90S on hip roll): every printed part changed, so the whole robot.
    # The foot is one PLA body now (no separate TPU sole).
    "v6-ankle-roll-v2": {
        # 01 = unattended overnight run: parts whose features were all printed fine before (pocket bridges <= 13 mm,
        # horizontal holes, flat plates with brim). 02 = watched: the shank sides (21 mm bridge over the MG996R pocket + a 3 mm
        # ledge, first print in this orientation). All 17 parts don't fit one 220 x 220 bed with 5 mm brims anyway.
        "01 overnight": ["base_plate", "L_foot", "R_foot", "L_hiproll_servo_mount", "R_hiproll_servo_mount",
                         "L_hiproll_rear_support", "R_hiproll_rear_support", "L_hip_casing", "R_hip_casing",
                         "L_thigh_side", "R_thigh_side", "L_thigh_yoke", "R_thigh_yoke", "L_shank_yoke", "R_shank_yoke"],
        "02 shanks MG996R (watch)": ["L_shank_side", "R_shank_side"],
    },
    # v3: shank sides 2.2 mm deeper, feet changed; the rest is identical to v2.
    "v6-ankle-roll-v3": {
        # 01 = unattended overnight run: parts whose features were all printed fine before (pocket bridges <= 13 mm,
        # horizontal holes, flat plates with brim). 02 = watched: the shank sides (21 mm bridge over the MG996R pocket + a 3 mm
        # ledge, first print in this orientation). All 17 parts don't fit one 220 x 220 bed with 5 mm brims anyway.
        "01 overnight": ["base_plate", "L_foot", "R_foot", "L_hiproll_servo_mount", "R_hiproll_servo_mount",
                         "L_hiproll_rear_support", "R_hiproll_rear_support", "L_hip_casing", "R_hip_casing",
                         "L_thigh_side", "R_thigh_side", "L_thigh_yoke", "R_thigh_yoke", "L_shank_yoke", "R_shank_yoke"],
        "02 shanks MG996R (watch)": ["L_shank_side", "R_shank_side"],
    },
}
# Plates printed in TPU (filament 2), one object at a time: plate name -> True
TPU_PLATES = {"v6": ["03 soles TPU"]}.get(VERSION, [])
PLATES = ALL_PLATES[VERSION]
# Per-object tree supports (supports are off in the process). Feet (ankle roll v2/v3): in each ankle ear the top block
# cantilevers 10-14 mm sideways over a ~7.5 mm slot, flat underneath, held by a pillar on one side only.
# Set in the 3mf after arranging: Orca's arrange fails (-21) on any plate that has an object with supports on.
# normal + snug = columns only right under the overhang (they stand on the ear's lower half, inside the slot).
SUPPORTED = {"enable_support": "1", "support_type": "normal(auto)", "support_style": "snug"}
SUPPORT_PARTS = ["L_foot", "R_foot"] if VERSION.startswith("v6-ankle-roll") else []
# Filament file in orca/settings (default: the PLA one) and process changes, per version.
FILAMENT = {"v6-ankle-roll-v3": "petg_filament.json"}.get(VERSION, "filament.json")
PROCESS_OVERRIDES = {
    # PETG (the process is tuned for PLA; these are the values PETG can't take as they are). The same three values are the
    # Orca process preset "0.20mm Bhai-ped PETG @Creality Ender3V3SE 0.4" (2026-11-30).
    # initial_layer_infill_speed: the first-layer fill ran at 80 mm/s (walls and brim at 30). PETG doesn't bond to the bed that
    #   fast: on 2026-11-29 the fill tore up and balled on the nozzle while the 30 mm/s outline was fine. 30 like the walls.
    # bridge_speed: 13 mm (hip casing, thigh side) and 21 mm (shank side) bridges over servo pockets; PETG sags more than PLA
    #   when bridged fast, so 30 mm/s (the process has 100).
    # support_top_z_distance (feet only): PETG welds to its supports, so one full layer of gap instead of 0.15 mm.
    "v6-ankle-roll-v3": {"initial_layer_infill_speed": "30", "bridge_speed": "30", "support_top_z_distance": "0.2"},
}.get(VERSION, {})
FILAMENT_OVERRIDES = {
    # On top of the Orca PETG preset (which says it is uncalibrated). Both values were also saved into that preset on 2026-11-30.
    # filament_max_volumetric_speed: at the preset's 8 mm3/s the solid and sparse infill ran exactly at the limit and the inner
    #   walls at 7.0, with nothing measured to show the hotend melts that much PETG at 240 C. 6 leaves a margin; costs ~40 min.
    # slow_down_layer_time: above 26 mm only the feet's ankle ears print (4 small islands, with 4 mm pillars at 28-35 mm), and
    #   layers took 8 s there. PETG stays soft longer than PLA, so 15 s per layer.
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
