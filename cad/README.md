# Mechanical designs

All CAD revisions are provided in standard STEP (`.step`) format, with native SolidWorks and Fusion 360 project files archived as `.zip` bundles so assembly references stay intact.

## Final build (`v7/`)

The robot built, calibrated, simulated in MuJoCo, and walked on Demo Day (8× MG996R, ankle-roll architecture, PETG frame). See [`print/README.md`](../print/README.md) for the v7 OrcaSlicer `.3mf` projects and PETG print settings.

| File | Description |
|---|---|
| [`v7/bhaiped-v7.step`](v7/bhaiped-v7.step) | Final full robot assembly with pitch-clearance hip links fitted (used by [`firmware/sim/cad_to_meshes.py`](../firmware/sim/cad_to_meshes.py)) |
| [`v7/hip-ankle-link-pitch-clearance.step`](v7/hip-ankle-link-pitch-clearance.step) | Standalone revised hip link with extra pitch clearance |
| [`v7/bhaiped-v7-solidworks.zip`](v7/bhaiped-v7-solidworks.zip) | SolidWorks assembly and part files (`.SLDASM` + `.SLDPRT`) |

## Archived & backup revisions (`archive/`)

| STEP assembly | Date | Project archive | Description |
|---|---|---|---|
| [`archive/bhaiped-mg90-2026-12-27.step`](archive/bhaiped-mg90-2026-12-27.step) | 2026-12-27 | [`bhaiped-mg90-2026-12-27-solidworks.zip`](archive/sources/bhaiped-mg90-2026-12-27-solidworks.zip) | Lightweight 8× MG90S ankle-roll backup design (unprinted) |
| [`archive/bhaiped-v7-before-clearance.step`](archive/bhaiped-v7-before-clearance.step) | 2026-12-09 | [`bhaiped-v7-before-clearance-solidworks.zip`](archive/sources/bhaiped-v7-before-clearance-solidworks.zip) | Earlier v7 all-MG996R assembly before the hip-link pitch clearance revision |
| [`archive/bhaiped-v6-ankle-roll-v3.step`](archive/bhaiped-v6-ankle-roll-v3.step) | 2026-11-29 | [`bhaiped-v5-v6-fusion.zip`](archive/sources/bhaiped-v5-v6-fusion.zip) | v6 ankle-roll v3 (6× MG90S + 2× MG996R on ankle roll, printed in PETG) |
| [`archive/bhaiped-v6-ankle-roll-v2.step`](archive/bhaiped-v6-ankle-roll-v2.step) | 2026-11-29 | [`bhaiped-v5-v6-fusion.zip`](archive/sources/bhaiped-v5-v6-fusion.zip) | v6 ankle-roll v2 (pre-deepened shank sides) |
| [`archive/bhaiped-v6-hip-roll.step`](archive/bhaiped-v6-hip-roll.step) | 2026-11-28 | — | v6 hip-roll (6× MG90S + 2× MG996R on hip roll, ankle pitch) |
| [`archive/bhaiped-v5.step`](archive/bhaiped-v5.step) | 2026-11-22 | [`bhaiped-v5-v6-fusion.zip`](archive/sources/bhaiped-v5-v6-fusion.zip) | v5 all-MG90S design (printed in PLA/TPU) |
