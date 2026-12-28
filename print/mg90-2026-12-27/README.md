# Bhai-ped MG90S print setup

Umer's [STEP assembly](../../cad/MG90%202026-12-27/Full%20Robot%20Assembly.STEP) and [SolidWorks archive](../../cad/MG90%202026-12-27/MG90%20Model.zip) came from Project Bhai-ped on 27 December 2026. The STEP file supplied all 17 printed parts at original scale. The eight MG90S servos and eight horns are purchased hardware. L and R refer to negative and positive X in the assembly.

Open [MG90_PETG.3mf](MG90_PETG.3mf) as a project in OrcaSlicer. Each G-code file below matches the corresponding embedded toolpath. Re-slice if you change anything in the project.

| Print order | Contents | OrcaSlicer estimate | PETG including support |
|---|---|---:|---:|
| [01](MG90_PETG_01.gcode) | Right leg without foot and the top plate, 8 parts | 3 h 33 min | 51.36 g |
| [02](MG90_PETG_02.gcode) | Left leg and both feet, 9 parts | 4 h 46 min | 69.18 g |

![Both plates viewed from above](plates.png)

## Before plate 2

Remove the brims and clear support from the servo pockets. Dry-fit an MG90S in the right hip-roll holder and move both links through their travel by hand. Check for binding before printing the opposite side. The STEP solids overlap by about 0.18 mm at the right hip-roll servo, 0.06 mm at the hip–knee link and 0.25 mm at the knee–ankle link along the local contact directions in the assembly pose. The hip-pitch supports also intersect the top plate by 0.005 mm. These are static CAD observations. Physical fit and full travel remain untested. The original geometry is unchanged.

## Slicer settings

Creality Ender-3 V3 SE with a 0.4 mm nozzle and Generic PETG. The Bhai-ped process uses 0.20 mm layers, four walls, 15% infill, a 5 mm outer brim, 240 °C nozzle, 75 °C bed, 30 mm/s first-layer walls and fill, and 6 mm³/s maximum flow. Normal snug supports are enabled on the ankle, hip-pitch and knee-pitch holders and both feet. The [parts list](parts.csv) gives dimensions in print orientation for each [STL](stl/).

Check the loaded filament and nozzle before printing. OrcaSlicer flagged the bed temperature and nozzle hardness as described in the [project print guide](../README.md). Check the PETG Z offset on the printer. It is outside the G-code.
