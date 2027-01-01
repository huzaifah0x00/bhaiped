# Bhai-ped v7: print files & settings

OrcaSlicer projects and tuned PETG settings for the final **Bhai-ped v7** build (8× MG996R). Open any `.3mf` file in OrcaSlicer (`File › Open Project`) and slice for your printer. Earlier print folders (`v5`, `v6-ankle-roll-v3`, `mg90-2026-12-27`) and raw `.gcode` files are preserved in git history.

## v7 OrcaSlicer projects

| Project | Contents |
|---|---|
| [`v7/bhaiped_v7_2026-12-07.3mf`](v7/bhaiped_v7_2026-12-07.3mf) | Full v7 assembly plate layout |
| [`v7/bhaiped_v7_2026-12-09_changes.3mf`](v7/bhaiped_v7_2026-12-09_changes.3mf) | Updated Dec 9 plate (includes embedded Ender-3 V3 SE PETG G-code) |
| [`v7/bhaiped_v7_2026-12-09_cad_changes.3mf`](v7/bhaiped_v7_2026-12-09_cad_changes.3mf) | Dec 9 revised CAD parts (includes embedded PETG G-code) |
| [`v7/bhaiped_v7_hip_pitch_clearance_links.3mf`](v7/bhaiped_v7_hip_pitch_clearance_links.3mf) | Final revised hip links with extra pitch clearance ([before/after](v7/hip_pitch_clearance_before_after.png), [push test](v7/hip_link_push_test.png)) |

To extract the original Ender-3 V3 SE G-code embedded inside the two Dec 9 `.3mf` projects:

```sh
unzip -p print/v7/bhaiped_v7_2026-12-09_changes.3mf Metadata/plate_1.gcode > bhaiped_v7_2026-12-09_changes_PETG.gcode
unzip -p print/v7/bhaiped_v7_2026-12-09_cad_changes.3mf Metadata/plate_1.gcode > bhaiped_v7_2026-12-09_cad_changes_PETG.gcode
```

## Tuned PETG settings (Creality Ender-3 V3 SE, 0.4 mm nozzle)

Base presets live in [`orca/settings/`](orca/settings/). Key overrides used for PETG brackets so screws self-tap cleanly without warping or first-layer tearing:

| Setting | Value | Reason |
|---|---|---|
| Layer height / walls | **0.20 mm / 4 walls** | Brackets are 3–5 mm thick and screws self-tap into walls |
| Nozzle / bed temp | **240 °C / 75 °C** | Generic PETG; ignore Orca's 70 °C softening-point warning |
| First-layer infill speed | **30 mm/s** | 80 mm/s tore up and balled on the nozzle |
| Max volumetric speed | **6 mm³/s** | Keeps PETG melt consistent on stock V3 SE hotend |
| Min layer time | **15 s** | Prevents small upper islands from overheating |
| Bridge speed | **30 mm/s** | Reduces sagging across servo-pocket bridges |
| Brim / elephant-foot comp | **5 mm outer / 0.1 mm** | Holds corners flat without narrowing servo pockets |
| Support top gap | **0.20 mm** | Prevents PETG supports from welding to parts |
| Printer Z-offset | **+0.04 mm** vs PLA | Set on the printer so PETG first layer isn't over-squished |

## Orca presets & timelapse recorder

- [`orca/`](orca/) holds flattened OrcaSlicer JSON profiles (`settings/`) and helper scripts (`flatten.py`, `make_petg.py`, `add_tpu.py`).
- [`timelapse/record.py`](timelapse/record.py) captures SD-card print timelapses from an OctoPi camera (`http://octopi.local/webcam/?action=snapshot`) without parking the printhead. Output `.mp4` files and `frames-*/` directories stay ignored by git.

```sh
cd print/timelapse
systemd-run --user --unit=bhaiped-timelapse --collect --working-directory="$PWD" systemd-inhibit --what=sleep:idle:handle-lid-switch --why="print timelapse" "$(command -v uv)" run --no-project --with numpy --with pillow python "$PWD/record.py" start <name>
```
