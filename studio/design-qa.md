# Desktop editor visual review

final result: passed

Compared [the chosen desktop concept](../docs/design/animation-concepts/desktop-studio.png) with Electron captures at 1672 × 941, scale 1, step 2 of an eight-step sequence, left knee −25°, ghost visible and preview range 1–3. Also checked 1040 × 680 after duplicating a step and the library dialog. Reproduce with `npm run smoke` after building.

| Finding | Verification |
| --- | --- |
| P1. Additional thumbnails widened the entire small window and hid controls. | Constrained the grid and moved overflow to the filmstrip. All window controls, angle inputs and transport actions remain visible with nine steps. |
| P2. The joint label obscured the model and the foot touched the bottom edge. | Moved the label outside the leg, reversed the camera angle and widened its framing. Both feet, the knee handle and the corresponding field are visible. |
| P2. A second playhead remained after stopping. | Cleared the playback class and progress on stop. Verified one selection in the small capture and added a regression assertion. |

The graphite background, mint selection, DM Sans typography, full-width filmstrip and two-column inspector follow the concept. The real CAD mesh, lighting, pose angles and torque colors differ from the illustrated robot. The camera reset and simulation mode menu replace the ornamental view cube. The compact layout hides the normal local-save indicator. Captures for this review are in the temporary test directory `/tmp/bhai-studio-H14mU2` as `studio.png`, `small.png` and `library.png`. No physical robot commands were sent.
