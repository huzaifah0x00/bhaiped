# Bhai-ped: print files

## v7 print files

| Project | Contents |
|---|---|
| [December 7 assembly](v7/bhaiped_v7_2026-12-07.3mf) | Initial v7 plate and its [PETG G-code](v7/bhaiped_v7_2026-12-07_PETG_16h1m.gcode) |
| [December 9 changes](v7/bhaiped_v7_2026-12-09_changes.3mf) | Updated plate with embedded PETG G-code |
| [December 9 CAD changes](v7/bhaiped_v7_2026-12-09_cad_changes.3mf) | Changed parts with embedded PETG G-code |
| [Hip-pitch clearance links](v7/bhaiped_v7_hip_pitch_clearance_links.3mf) | Revised links and their [PETG G-code](v7/bhaiped_v7_hip_pitch_clearance_links_PETG.gcode) |

The two December 9 projects include their original toolpaths in `Metadata/plate_1.gcode`. To extract them byte-for-byte, run these commands from the repo root:

```sh
unzip -p print/v7/bhaiped_v7_2026-12-09_changes.3mf Metadata/plate_1.gcode > bhaiped_v7_2026-12-09_changes_PETG.gcode
unzip -p print/v7/bhaiped_v7_2026-12-09_cad_changes.3mf Metadata/plate_1.gcode > bhaiped_v7_2026-12-09_cad_changes_PETG.gcode
```

## Earlier revisions

For the v6 ankle-roll v3 build (MG996R on the ankle-roll joints), open the [PETG project](v6-ankle-roll-v3/bhaiped_v6-ankle-roll-v3.3mf) in OrcaSlicer (File › Open Project). The project contains both plates and their settings. Slice both plates before exporting G-code.

| Version | CAD | Project | Status |
|---|---|---|---|
| v6 ankle roll v3 | `../cad/bp v6 - ankle - roll - mg996r v3.step` (2026-11-29 22:29) | `v6-ankle-roll-v3/bhaiped_v6-ankle-roll-v3.3mf` | Whole robot in **PETG**, 2 plates, 12.0 h, 193 g, supports on the feet only |
| v6 | RMC archive (2026-11-28 13:53) | RMC archive | changed parts only: 10.0 h, 152 g, no supports |
| v5 | `../cad/bp v5.step` (2026-11-22 20:27) | `v5/bhaiped_v5.3mf` | printed; v6 reuses its thigh and shank yokes: ~8.2 h, 154 g, no supports. Plate layout edited in Orca (2026-11-23), see below |

## v6 ankle roll v3 plates (2026-11-29, PETG)
The MG996R moves to the ankle-roll joints (housed in the shank side); hip roll goes back to MG90S with one mount per side.
The foot is one body with the sole built in (112.6 mm long). v3 vs v2 (22:06, same evening): shank sides 2.2 mm deeper, feet changed
(+5.8 cm³, 1 mm taller); the other 13 parts are identical. From the repo root, `BP_VERSION=v6-ankle-roll-v3 freecadcmd print/split_step.py` regenerates the per-part files. `uv run --no-project python print/make_project.py v6-ankle-roll-v3` builds a project from those parts. It preserves the checked-in layout by default. Use `--force` in a scratch checkout to test a fresh build.

| Plate | Parts | Time | PETG |
|---|---|---|---|
| 01 overnight | base plate, L + R: foot, hip-roll servo mount, rear support, hip casing, thigh side, thigh yoke, shank yoke | 9.1 h | 149 g (1.6 g support) |
| 02 shanks MG996R (watch) | L + R shank side | 2.9 h | 44 g |

Export fresh G-code from OrcaSlicer and check that the first-layer fill is set to 30 mm/s for both PETG plates.

- **Split by failure risk.** Plate 02 has the shank sides: a 21 mm bridge over the MG996R pocket and a 3 mm ledge under the 16 mm disc
  on top, both unsupported, first print in this orientation. Print it while you watch. Plate 01 has only 13 mm pocket bridges, small
  horizontal holes and flat plates. All 17 parts don't fit one bed with 5 mm brims anyway.
- **Shank side lies flat**, servo opening down (`OVERRIDE` in `split_step.py`). Standing up (the auto pick) it prints with layers across
  the knee arm, which then breaks under bending. No support: Orca would put it inside the servo pocket.
- **Supports on the feet only** (`SUPPORT_PARTS` in `make_project.py`, normal + snug). In each ankle ear the top block cantilevers
  10–14 mm sideways over a ~7.5 mm slot, flat underneath, held by a pillar on one side. The support blocks stand in those slots
  (z 26–36); one thin column also runs up the 4 mm notch of the front ear to z 51 (not needed, Orca adds it). Break them out after printing.
- **PETG** = the Orca preset "Generic PETG @Ender3V3SE" (240 °C, bed 75 °C, fan 30–50 %, 80 % on overhangs, flow 0.95),
  flattened by `orca/make_petg.py` into `orca/settings/petg_filament.json`. The preset is uncalibrated (its own note says so).
  The process is tuned for PLA; what PETG needed changed (`PROCESS_OVERRIDES`, `FILAMENT_OVERRIDES` in `make_project.py`):
  | Setting | PLA process / preset | PETG | Why |
  |---|---|---|---|
  | First-layer infill speed | 80 mm/s | **30** | **The first attempts failed on this (2026-11-29):** the fill tore up and balled on the nozzle while the 30 mm/s outline and brim were fine |
  | Max volumetric speed | 8 mm³/s (preset) | **6** | At 8 the infill ran exactly at the limit and inner walls at 7.0, with nothing measured for this hotend and filament. +40 min |
  | Min layer time | 8 s (preset) | **15 s** | Above 26 mm only the feet's ankle ears print (small islands); PETG stays soft longer. Layers at 30–35 mm still take ~9 s (Orca doesn't go below 20 mm/s) |
  | Bridge speed | 100 mm/s | **30** | 13 mm and 21 mm bridges over the servo pockets; PETG sags more on fast bridges |
  | Support top gap | 0.15 mm | **0.2** | PETG welds to supports |
  Checked in the G-code and left alone: first-layer walls and brim 30 mm/s, fan off for the first layers then 30 % (80 % on bridges),
  outer wall 60, inner wall ≤ 78, infill ≤ 84 mm/s (all ≤ 6 mm³/s), overhang walls 10 mm/s, retraction 0.8 mm + 0.4 mm Z hop, 4 walls, 5 mm brim.
  **Orca presets (2026-11-30):** the filament preset "Generic PETG @Ender3V3SE" now has 6 mm³/s and 15 s; the three process values are the new
  preset "0.20mm Bhai-ped PETG @Creality Ender3V3SE 0.4" (the PLA one is unchanged). For a new PETG project pick both.
  **Not in the G-code, set on the printer:** Z offset about +0.04 mm above the PLA value (−1.10 → −1.06) so the first layer isn't
  squashed (PETG then sticks to the nozzle). Put it back for PLA.
- Orca warnings "bed temperature higher than filament" (75 °C bed vs PETG's 70 °C softening point, normal for PETG) and "nozzle hardness" can be ignored.
- The L and R hip-roll servo mounts differ in CAD (8.64 vs 8.82 cm³). Each is printed as drawn; ask which is right.

## v6 plates (2026-11-28)
v6 puts MG996R servos on the two hip-roll joints (the other six stay MG90S). The STEP and print project are in the original RMC archive.

| Plate | Parts | Time | Filament | What changed from v5 |
|---|---|---|---|---|
| 01 hip MG996R | servo holder, L + R rear support ("Alligner"), L + R hip casing | 2.4 h | 37 g PLA | **New:** one 113 × 41 × 10 mm holder for both MG996R replaces the two hip-roll servo mounts. Rear supports are narrower (13.6 mm, was 17.7). Hip casing is 1 mm longer, with a new horn seat for the MG996R arm |
| 02 feet | L + R foot inner and outer bracket | 2.0 h | 40 g PLA | Feet are 100 mm long (was 80) and 1 mm wider per bracket |
| 03 soles TPU | L + R sole | 3.2 h | 27 g **TPU** | 58.7 × 103.2 mm (was 56.7 × 83.2). One object at a time, 90 mm apart. Load TPU first |
| 04 base | base plate | 0.8 h | 24 g PLA | The four rear-support holes moved 1.8 mm (x = ±34.68 and ±41.08, was ±32.9 and ±42.85). The servo-holder holes did not move |
| 05 leg sides (0.3 mm change) | L + R thigh side, L + R shank side | 1.5 h | 25 g PLA | **Optional.** v5 has a 0.35 mm deep, 25.7 × 17.4 mm recess on each of the two outer faces. In v6 those faces are flat (+313 mm³ per part). |

Not in the project, **reuse the v5 prints:** L + R thigh yoke, L + R shank yoke (identical in v6).

Changes made during print preparation:
- **Right rear support:** in CAD it lacks the 13.6 × 2.3 mm slot that the left one has. `R_hiproll_rear_support`
  is printed as the mirror of the left (`MIRROR_FROM` in `split_step.py`).
- **Stray sliver:** a loose 3.3 × 1.1 × 10 mm body sits in the holder's left servo-ear screw notch. It touches the holder along two edges only,
  has no twin on the right. The print preparation drops it.

The TPU plate is built by `orca/add_tpu.py` and a second slice (see "New CAD version").

## v5 plates
Edited in Orca on 2026-11-23 (the file is the source of truth now; `make_project.py v5` would overwrite these edits):
L hip casing moved onto plate 01; L thigh side + L shank yoke moved to a new plate 6; plate 05 is empty.
Plate 01 was printed 2026-11-22/23 (220 °C, with a 90 min pause).
v4 (`bp v4.step`, `print/v4/`) was deleted on 2026-11-28; only its plate 01 fit test was ever printed.

Original generated layout:

| Plate | Parts | Time | PLA |
|---|---|---|---|
| 01 left leg | L hip-roll servo mount + rear support, thigh yoke + side, shank yoke + side, foot inner + outer bracket | 2.8 h | 47 g |
| 02 right leg | R hip casing + the same 8 parts, right side | 3.3 h | 53 g |
| 03 soles | L and R foot sole | 0.8 h | 21 g |
| 04 base | base plate | 0.8 h | 23 g |
| 05 L hip casing (spare) | **skip**: the v4 one from the fit test is reused | 0.5 h | 7 g |

What v5 reuses from the v4 prints:
- **L hip casing:** reused. v5 only widened its two horn-screw holes (4.66 → 5.06 mm) and one horn pocket (8.4 → 9.0 mm).
  The v4 one fit, so plate 05 is only a spare in case you want the new clearances.
- **L thigh yoke, L hip-roll servo mount:** reprint them (they're on plate 01). Both changed in v5: the mount is 10 mm taller,
  and the yoke is longer and thicker.

**Soles in TPU (2026-11-24):** the project has a second filament, "Generic TPU 95A @Ender3V3SE", and both soles use it.
The soles also have per-object TPU speeds (outer wall 20 mm/s etc.; from the "0.20mm TPU" process) and no brim. Orca ignores per-object
first-layer speeds, so in the project the soles' first layer runs at ~30 mm/s (limited by TPU's 3 mm³/s); the ready G-code below uses 15 mm/s.
Plate 3 prints **one object at a time** (per-plate print sequence), so the soles are spaced 90 mm apart (the extruder clearance).
Bed 45 °C, nozzle 230 °C for the first layer then 225 °C. Ready G-code: `v5/bhaiped_v5_soles_TPU.gcode` (2 h 41 min, 21 g; Orca's own slice of plate 3: 2 h 33 min).
Load TPU before printing plate 3.
`orca/add_tpu.py` adds the TPU filament to a project (`orca/settings/tpu_project_settings.json` is the flattened TPU preset).

## v5 changes from v4 (CAD)
- The whole leg sits **9.5 mm lower** relative to the base. The hip-roll servo mounts and rear supports are 10 mm taller.
  Thigh and shank stay 59.6 mm (joint to joint). The robot is about 9.5 mm taller.
- Thigh/shank sides and yokes are bulkier (+15 to +40 % volume). The lower leg is shifted 1 mm outward.
- Base plate: the servo-mount screw holes moved 2 mm inward (spacing 18 → 14 mm), to match the new mounts.
- Feet unchanged.
- **Fixed in the print files, not in CAD:** the right hip-roll servo mount still has the old tight pocket
  (23.0 mm vs 23.8 mm on the left). `R_hiproll_servo_mount` is printed as an exact mirror of the left one, which passed the fit test
  (`MIRROR_FROM` in `split_step.py`). Tell the CAD person.

## Settings (Orca presets, in your Orca config)
- Printer: "Creality Ender-3 V3 SE 0.4 nozzle - 2"
- Process: **"0.20mm Bhai-ped @Creality Ender3V3SE 0.4"**
- Filament: **"Creality Generic PLA @Ender-3V3-all - Bhai-ped 60C"**

| Setting | Stock | Used | Why |
|---|---|---|---|
| Wall loops | 2 | **4** | Brackets are 3–5 mm thick, and the screws self-tap into the walls. 2 walls is only ~0.9 mm around a hole |
| Elephant foot compensation | 0 | **0.1 mm** | Keeps the first layer from narrowing servo pockets and holes that start at the bed |
| Supports | off | off | Every overhang is a horizontal hole ≤ 12 mm or a ~13 mm bridge over a servo pocket |
| Brim | none | **5 mm, outer only** | The v4 fit test warped. The brim holds the corners down and peels off |
| Bed temperature | 55 °C | **60 °C** | Also against warping |
| Nozzle temperature | 220 °C | **225 °C** | 220 gave brittle layers on v5 plate 01; 230 fixed that but the next two prints jammed, so 225 (2026-11-23) |
| Avoid crossing walls | off | **on** | Fewer travels across perimeters, ~10 % fewer retractions |
| Part-cooling fan | 100 % | **40–60 %** (100 % on bridges/overhangs only) | Full fan cooled each layer before the next one bonded |
| Max volumetric speed | 18 mm³/s | **12 mm³/s** | 18 is more than the stock V3 SE hotend melts well; the plastic came out cooler than set |
| Flow ratio | 0.98 | **1.0** | Slight under-extrusion also weakens layers |

Not applied: more infill (adds weight; the hip-roll servo is near its limit), hole compensation (set it from a fit test if screws are tight).

## Open issues (ask the CAD person)
- The right hip-roll mount pocket (see above).
- Hole purposes and hardware: 1.5, 2.3–2.8, 3.0, 3.6, 4.2, 5.06, 7–7.8 mm. Which screws, inserts and pins?
- Electronics and battery mounting. The base has a 110 × 20 × 45 mm placeholder (`Component39`). It isn't printed and is kept for MuJoCo.
- Left = the −X side in CAD (Fusion's original; the right side is its mirror).

## New CAD version
Save it as `../cad/bp vN.step` (a suffix is fine: `bp v6 - MG996R.step`), then:
```
BP_VERSION=vN freecadcmd print/split_step.py    # STEP -> print/vN/parts/{step,stl}, parts.csv
uv run --no-project python print/make_project.py vN  # -> print/vN/bhaiped_vN.3mf, stats.json
# soles in TPU: add filament 2, then slice again with both filaments
uv run --no-project python print/orca/add_tpu.py print/vN/bhaiped_vN.3mf print/orca/settings/tpu_project_settings.json L_foot_sole R_foot_sole
orca-slicer --load-settings 'print/orca/settings/machine.json;print/orca/settings/process.json' --load-filaments 'print/orca/settings/filament.json;print/orca/settings/tpu_filament.json' --slice 0 --export-statistics --export-3mf out.3mf --outputdir /path/to/empty-dir print/vN/bhaiped_vN.3mf
```
- `split_step.py`: `NAMES_V5`/`NAMES_V6` map Fusion labels to part names (the labels change between versions; add `NAMES_VN`). `OVERRIDE` sets orientations (hip casing on its side for
  torsion strength, sole flat); otherwise the face with the least overhang goes down. `MIRROR_FROM` swaps a part for the
  mirror of another.
- `make_project.py`: `ALL_PLATES[vN]` lists the parts on each plate; add an entry for the new version. `TPU_PLATES` marks plates that print one object at a time. Orca arranges each plate,
  and the script fails if a plate doesn't fit or parts end up on an extra plate.
- `orca/settings/tpu_filament.json`: the TPU preset as a filament file, made from `tpu_project_settings.json`.
- `orca/settings/`: flattened copies of the three presets for the Orca command line (it can't resolve `inherits`).
  Printer host and API key are removed. If you change a preset in Orca, re-create them with `orca/flatten.py`
  (needs `ORCA_SYS` = a folder of unpacked vendor profiles; Orca 2.5 stores them packed as `.opc`).

## Timelapse / Octolapse (2026-11-23)
Octolapse (stabilized timelapse: parks the head every layer) was on for two prints of L thigh side, and **both jammed at ~2–3 mm**.
The same part printed fine with Octolapse off. Octolapse stays **off**. OctoPrint's built-in timelapse is on, set to "on layer change"
(no extra printer moves). If you want Octolapse again, try its "Snap to Print" trigger (no parking move) on a small test part first.

**Prints from the SD card (not through OctoPrint): `timelapse/record.py`** (2026-11-29). It pulls a frame from the OctoPi camera
(`http://octopi.local/webcam/?action=snapshot`, 640 × 480) every 10 s, on this laptop, so no extra printer moves. It can start before
the print: it stops by itself 20 min after the print goes still and keeps only the printing part in `timelapse/<name>.mp4`
(frames stay in `timelapse/frames-<name>/`, not in git). The laptop must stay on and on Wi-Fi, and the printer needs light.
```
cd print/timelapse
systemd-run --user --unit=bhaiped-timelapse --collect --working-directory="$PWD" systemd-inhibit --what=sleep:idle:handle-lid-switch --why="print timelapse" "$(command -v uv)" run --no-project --with numpy --with pillow python "$PWD/record.py" start <name>
journalctl --user -u bhaiped-timelapse -f      # progress
uv run --no-project --with numpy --with pillow python record.py stop <name>
```

The recorder needs FFmpeg and an OctoPi camera reachable at `octopi.local`.
