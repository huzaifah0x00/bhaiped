# Bhai-ped Pose Studio

[Open Pose Studio](https://bhaiped.huzaifah.dev/) in Chrome or Chromium. The simulator and shared saved library are public; no sign-in is required. See **Server storage** below.

Run the pose editor locally from this directory:

```bash
npm install
npm run dev
```

Open the local address printed by Vite in Chrome or Chromium. The first command installs the JavaScript dependencies. Starting the app uses `uv` to build the browser scenes from the shared [v7 MuJoCo model](../firmware/sim/model.xml) and copy its meshes. To pick up edits while Vite is running, run `npm run model` and refresh the page.

The page uses Web Bluetooth with the [Bhai-ped firmware in `firmware/`](../README.md#firmware). The servo outputs start off at boot. Connect, then use **Read robot targets** if you want the draft to start from the robot's commanded target angles. Connecting does not move the servos. Live control starts off: pose edits still run in MuJoCo, but are not sent to the robot. **Apply current pose** explicitly sends the draft to all eight servos and enables them. With live control on, edits are sent to servos that are already enabled. **Servos off** releases all channels and turns live control off; individual servo power controls are under Advanced. The robot may still complete a command already being transmitted when live control is switched off.

Use the joint selector, +/- buttons or up/down keys to adjust a pose; hold Shift for 5-degree keyboard nudges. Enable **Link joints**, then choose a preset or click joints in the left/right grid and flip their +/− directions. Nudge the selection together, preserving existing offsets; a limit on any selected joint blocks the group. The Both legs option mirrors relative adjustments without snapping the other leg to an equal angle. **Move together** nudges the linked hip/knee joints for crouch or the linked hip/ankle rolls for weight shift. These are kinematic starting points; check the physical direction and balance before using them on the robot. Fine-tune numeric values under **All joint values**. Save poses with **Save pose**. Poses, saved animations and the working recording use the server library; the bottom-left status confirms when writes finish.

Open **Share or import poses** in Saved poses. Choose all saved poses or the current pose, then click **Copy shown text** or select the export text manually. Paste incoming text into **Paste poses to preview**. The preview shows each pose that will be added and reports duplicates or invalid lines. Click **Add to library** to save the previewed poses. Each line uses the format `{0, 0, 0, 0, 0, 0, 0, 0}, // Pose name`. The angle order is hip roll, hip pitch, knee, ankle roll, first for the left leg and then for the right. Use **Add** beside a saved pose to put it in the animation.

### Trace foot trajectories

Turn on **Trace feet** below the simulator to follow the center of each sole while editing a pose or previewing a motion. Teal marks the left foot and orange marks the right. The side and top graphs plot height (Z) and lateral position (Y, positive to the left) against forward position (X) in world millimeters. Height is measured from the floor, including when **On stand** is enabled.

**Clear trace** starts both paths at the current pose without moving the robot. Resetting the simulation, switching between floor and stand, or starting a preview also starts fresh. Each foot keeps up to 3,000 segments sampled at 50 Hz, skipping movements below 0.1 mm.

### Play a built-in gait

Keep the robot supported. Connect and press **Walk**, **Pace** or **Rapid** under the simulator. Start with Walk at the default 1 second. Each button enables all eight leg servos, moves to the start pose, waits 0.75 seconds and plays once. A previously unpowered servo receives its start position immediately. The robot has no position feedback or fall detection.

**Stop & hold** freezes the commanded pose, including during setup. A delayed frame extends playback, with at least 20 ms between commands. Completion or a detected disconnect holds position. **Servos off** releases the joints. Wireless stops can be delayed.

**Clip length** selects up to 10 seconds of the original recording. Set **Playback rate** before starting the robot or preview. At 25 Hz (half speed), a 1 s clip takes 2 s and ends on the same pose. The slider spans 10–50 Hz. The ESP32 interpolates joint targets every 20 ms and keeps PWM at 50 Hz. **Amplitude** only affects the simulator. **Load frame** copies a pose to the editor with live control off.

2026-12-29 02:15 PKT — Slower playback requires both this version of Pose Studio and [updated firmware](../README.md#upload-over-wi-fi) with gait protocol 3. Protocol 2 robots can still play at 50 Hz. Earlier versions of Pose Studio disable gait playback on protocol 3 robots.

The web app and firmware build both use `servo-control/web/gaits.json`. To replace the recordings, run `gpu-python export_gaits.py` from `rl/` and flash the rebuilt firmware once.

### Capture an animation

**2026-12-17:** Adjust joints and click **Capture step** in the pose editor; repeat without naming or saving individual poses. Captures store editor target angles, not measured robot positions, and default to zero hold. Existing speed-based playback is unchanged.

- **Edit** loads a step into the editor and turns live control off; it never sends a robot command. Adjust it, then **Update #…** to replace only that step. **Capture step** always appends.
- Use **↑ / ↓**, **Remove**, and **Hold (s)** to arrange the sequence. **Speed (°/s)** sets the target ramp speed moving into that step in simulation and on the robot (1–1000; blank uses the main speed). Playback restores the main speed when stopped or complete. This is a commanded speed, not a guaranteed motor speed. **Undo** recovers recording edits until refresh. Updating a library-linked step creates an independent capture, leaving the saved pose unchanged.
- The working recording, name, editor angles, and selected step auto-save on the server. Refresh restores them with live control off. **Servos off**, disconnecting, and resetting the pose or simulation do not erase steps. After a fall, support the robot, edit a recovery step, and explicitly apply it when ready; unpowered servo positions are unknown.
- **Save animation** stores a separate copy and keeps the recording open. **New** and loading another animation ask before replacing a nonempty recording. The recording is shared by browsers using the same server. Export backups of important work. Server storage failures appear in the persistent bottom-left status.

**Share or import animations** uses `Animation: name` followed by lines such as `1s {0, 0, 0, 0, 0, 0, 0, 0}, // Stand`. A step speed adds an optional token: `1s speed=30 {0, 0, 0, 0, 0, 0, 0, 0}, // Stand`. Old animations without speeds keep using the main speed. Exact name-and-angle matches link to saved poses; other steps import as independent captures, without requiring a pose library import. Replacing a saved pose still updates linked animation steps, but not captured ones.

Run tests with `node --test web/*.test.js server/*.test.js`.

Turn on **Loop** before playing an animation to move directly from the last pose back to the first. Use **Stop preview** or **Stop robot playback** to end the loop.

The floor mode uses the free-body MuJoCo model, including gravity, sole contact and friction. As of 2026-12-17, soles use sliding friction 1.0 as a rubber-like grip estimate (`condim=3`); the floor remains 0.4. MuJoCo uses the higher coefficient for this pair. Sole geometry remains rigid; rubber compliance is not modeled. **On stand** fixes the pelvis above the floor to inspect joint movement without balancing. The orange marker is the estimated center of mass; motor parts are colored by requested torque compared with the simulated motor limit. **Show torque** reveals the numeric table. These results are estimates, not measurements from the physical robot: servo backlash, actual loads and mounting, and most leg-to-leg collisions are not modeled. A joint's actual angle is not reported by the current firmware.

Build with `npm run build`; use `npm run preview` locally to serve both `dist/` and the library API. Serving `dist/` alone supports simulation but not saving. The app requires a secure browser context for Web Bluetooth; opening the HTML file directly does not run the bundled application. No physical robot is needed to use the simulation.

## Server storage

2026-12-29 12:27 PKT — Added disk-backed storage and a frontend/API deployment bundle. Library data is separate from releases and Git; stale browsers cannot overwrite newer saves.

- `npm run dev` and `npm run preview` include `/api/library`. Data lives in ignored `data/library.json`, with the preceding version in `library.json.previous`. Back up this directory. `BHAIPED_LIBRARY_FILE` overrides the path. Run only one server process per library file.
- On the first visit to an empty server, existing browser poses, animations and recording migrate together. Original browser storage is retained. If the server already has data, it wins; export/import other browser libraries separately using the old app before switching them over.
- Writes are debounced; wait for **Saved on server** before closing. A stale browser cannot overwrite a newer revision: export unsaved work and reload after a conflict. This is one shared library/draft, not multi-user accounts or live collaborative editing.
- Standalone API: `BHAIPED_LIBRARY_FILE=/var/lib/bhaiped/library.json node server/start.js` (Node 22; loopback port 4174 by default). Keep data outside release directories and the public web root.
- Production runs `bhaiped-library.service` on loopback port 4174. Nginx exposes `/api/library` over HTTPS; `/api/health` reports only the deployed revision. `/_server/` is not public. Service, Nginx and sudoers templates live in `.github/deploy/` and require administrator installation when changed.
- 2026-12-29 — Library access is public by owner request. Anyone with the URL can read and modify saved data; no account or password is needed. Revision checks still prevent stale saves from overwriting newer changes.
- CI runs browser/storage and deployment receiver tests, builds the frontend and bundles the dependency-free API. CD switches both together, restarts the service, verifies API health and rolls back the release pointer if startup fails. External checks confirm matching revisions, public page contents and public library access. Releases are retained; data is never included in the deployment archive.

## Deployment

[Servo Control](https://github.com/huzaifah0x00/bhaiped/actions/workflows/servo-control.yml) tests and builds pull requests and pushes affecting this app, the shared simulation Python files, model, meshes or workflow. Successful pushes to `main` publish `dist/` plus the API, and check the live page, API health and [revision](https://bhaiped.huzaifah.dev/revision.txt). To redeploy, run the workflow manually on `main`. Firmware uploads are separate.

Cloudflare routes the hostname to Nginx on the droplet. Certbot handles HTTPS. The repository secrets `BHAIPED_KNOWN_HOSTS` (one IPv4 SSH host key line) and `BHAIPED_DEPLOY_KEY` (the dedicated private key) authenticate the upload. The `bhaiped` account's restricted key runs only `/usr/local/bin/bhaiped-deploy`, installed by an administrator from [the receiver](../.github/deploy/bhaiped.py). Changes to that script require a separate server install.

The receiver switches `/var/www/bhaiped/current` atomically, restarts the API and retains preceding releases. For a durable rollback, revert the offending change on `main`. For an immediate rollback, inspect `ls -l /var/www/bhaiped` on the server, then substitute the previous commit for `SHA` in this command on the server.

```bash
cd /var/www/bhaiped && test -f release-SHA/index.html && sudo -u bhaiped ln -s release-SHA .rollback && sudo -u bhaiped mv -Tf .rollback current
sudo systemctl restart bhaiped-library.service # use stop instead for old static-only releases
```
