# Bhai-ped Pose Studio

Run the pose editor locally from this directory:

```bash
npm install
npm run dev
```

Open the local address printed by Vite in Chrome or Chromium. The first command installs the JavaScript dependencies. Starting the app uses `uv` to build the browser scenes from the shared [v7 MuJoCo model](../firmware/sim/model.xml) and copy its meshes. To pick up edits while Vite is running, run `npm run model` and refresh the page.

The page uses Web Bluetooth with the [Bhai-ped firmware in `firmware/`](../README.md#firmware). The servo outputs start off at boot. Connect, then use **Read robot targets** if you want the draft to start from the robot's commanded target angles. Connecting does not move the servos. Live control starts off: pose edits still run in MuJoCo, but are not sent to the robot. **Apply current pose** explicitly sends the draft to all eight servos and enables them. With live control on, edits are sent to servos that are already enabled. **Servos off** releases all channels and turns live control off; individual servo power controls are under Advanced. The robot may still complete a command already being transmitted when live control is switched off.

Use the joint selector, +/- buttons or up/down keys to adjust a pose; hold Shift for 5-degree keyboard nudges. Enable **Link joints**, then choose a preset or click joints in the left/right grid and flip their +/− directions. Nudge the selection together, preserving existing offsets; a limit on any selected joint blocks the group. The Both legs option mirrors relative adjustments without snapping the other leg to an equal angle. **Move together** nudges the linked hip/knee joints for crouch or the linked hip/ankle rolls for weight shift. These are kinematic starting points; check the physical direction and balance before using them on the robot. Fine-tune numeric values under **All joint values**. Save poses in the browser with **Save pose**. Existing saved poses from the previous page are retained in the same browser and origin. Browser storage is tied to the URL and port: a different port or opening the old page as a file uses a different store.

Open **Share or import poses** in Saved poses. Choose all saved poses or the current pose, then click **Copy shown text** or select the export text manually. Paste incoming text into **Paste poses to preview**. The preview shows each pose that will be added and reports duplicates or invalid lines. Click **Add to library** to save the previewed poses. Each line uses the format `{0, 0, 0, 0, 0, 0, 0, 0}, // Pose name`. The angle order is hip roll, hip pitch, knee, ankle roll, first for the left leg and then for the right. Use **Add** beside a saved pose to put it in the animation.

### Capture an animation

**2026-12-17:** Adjust joints and click **Capture step** in the pose editor; repeat without naming or saving individual poses. Captures store editor target angles, not measured robot positions, and default to zero hold. Existing speed-based playback is unchanged.

- **Edit** loads a step into the editor and turns live control off; it never sends a robot command. Adjust it, then **Update #…** to replace only that step. **Capture step** always appends.
- Use **↑ / ↓**, **Remove**, and **Hold (s)** to arrange the sequence. **Undo** recovers recording edits until refresh. Updating a library-linked step creates an independent capture, leaving the saved pose unchanged.
- The working recording, name, editor angles, and selected step auto-save locally. Refresh restores them with live control off. **Servos off**, disconnecting, and resetting the pose or simulation do not erase steps. After a fall, support the robot, edit a recovery step, and explicitly apply it when ready; unpowered servo positions are unknown.
- **Save animation** stores a separate copy and keeps the recording open. **New** and loading another animation ask before replacing a nonempty recording. Auto-save is specific to this browser and URL; export a backup before clearing browser data. Storage failures are shown in the animation panel.

**Share or import animations** uses `Animation: name` followed by lines such as `1s {0, 0, 0, 0, 0, 0, 0, 0}, // Stand`. Exact name-and-angle matches link to saved poses; other steps import as independent captures, without requiring a pose library import. Replacing a saved pose still updates linked animation steps, but not captured ones.

Run tests with `node --test web/*.test.js`.

Turn on **Loop** before playing an animation to move directly from the last pose back to the first. Use **Stop preview** or **Stop robot playback** to end the loop.

The floor mode uses the free-body MuJoCo model, including gravity, sole contact and friction. **On stand** fixes the pelvis above the floor to inspect joint movement without balancing. The orange marker is the estimated center of mass; motor parts are colored by requested torque compared with the simulated motor limit. **Show torque** reveals the numeric table. These results are estimates, not measurements from the physical robot: servo backlash, actual loads and mounting, and most leg-to-leg collisions are not modeled. A joint's actual angle is not reported by the current firmware.

To build a static version, run `npm run build` and serve `dist/` from localhost or HTTPS. The app requires a secure browser context for Web Bluetooth; opening the HTML file directly does not run the bundled application. No physical robot is needed to use the simulation.
