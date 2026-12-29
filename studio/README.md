# Bhai-ped Studio

Run `./studio/launch.sh` from the repository root on Linux. It uses the system Electron 37 executable, Node and npm. Set `ELECTRON_BIN` to use another Electron binary. The launcher installs missing dependencies and stages the shared simulator model with uv if needed. To rebuild after CAD changes, run `npm --prefix servo-control run model` before relaunching.

## Animation editing

- Select a thumbnail to edit the step directly. Change its name at the top of the inspector. Drag a joint dot or the mint arc up or down. Hold Shift while dragging for fine movement. Enter numeric angles on the right.
- Drag empty space to orbit and scroll to zoom. The camera menu and reset button restore fixed views. Ghost pose shows the preceding step. The orange dot estimates the center of mass.
- Drag thumbnails to reorder. Insert starts from the current angles with fresh timing. Duplicate copies the name and timing too. Mirror swaps legs and reverses angle signs. A move that exceeds a joint limit is rejected.
- Shift-click a second thumbnail or drag either end of the green line to set the preview range. Double-click the line or use Ctrl+A for the full sequence. Loop resets to the first selected pose each pass.
- Pose preview uses the target angles with the lowest sole at floor level. Floor physics runs MuJoCo with the pelvis free. This is a simulation. Studio never sends commands to a physical robot.
- Preview begins at the first selected pose. Speed applies when moving into a pose. A blank speed previews at 10°/s and inherits the web player's default when exported. Negative holds start the next transition early.

| Keys | Action |
| --- | --- |
| Space / Esc | Toggle preview / stop |
| Left / Right | Previous / next step |
| Alt + Left / Right | Move selected step |
| Up / Down | Nudge selected joint by 1°, or 5° with Shift |
| Ctrl+D / Delete | Duplicate / remove step |
| Ctrl+Z / Ctrl+Shift+Z | Undo / redo |
| Ctrl+S | Save a version to the library |

## Library

The first launch takes a snapshot of the working web recording, the newest valid animation or a neutral pose. Later launches restore the local draft. Opening another sequence replaces this draft. Undo is available until you close Studio. Library poses become independent angle copies.

The default API is the local Pose Studio server at `http://127.0.0.1:5173/api/library`. If it is offline, editing and previews still work. Run `npm --prefix servo-control run dev` for the local server, or set `BHAIPED_SERVER` to an existing server origin when launching Studio. Only run one server process per library file.

Save to library reads the latest revision, appends a uniquely named animation, and preserves the recording, poses and other animations. A concurrent write can reject the save. Retry from the local draft. Refresh an already-open web editor after saving, taking care to finish or export its pending edits first.

## Development

From this folder run `npm test` for the sequence and library tests, then `npm run build && npm run smoke` for an Electron window test with a disposable profile and loopback API. The test prints its temporary screenshot directory. The local MuJoCo build uses generated JavaScript bindings, so the renderer allows dynamic evaluation. Scripts and model files come from the bundled app. The sandboxed renderer has no Node access and library requests go through the main process.
