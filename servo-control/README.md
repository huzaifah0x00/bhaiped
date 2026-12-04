# Bhai-ped Pose Studio

Run the pose editor locally from this directory:

```bash
npm install
npm run dev
```

Open the local address printed by Vite in Chrome or Chromium. The first command installs the JavaScript dependencies. Starting the app also uses `uv` to generate the browser model and copy the CAD meshes from `firmware/sim/`; it does not upload firmware. Regenerate the model by restarting the app after changing the simulation's geometry, mass, or actuator settings.

The page uses Web Bluetooth with the existing Bhai-ped firmware. Connect, then use **Read robot targets** if you want the draft to start from the robot's commanded target angles. Connecting does not move the servos. Live control starts off: pose edits still run in MuJoCo, but are not sent to the robot. **Apply current pose** explicitly sends the draft to all eight servos and enables them. With live control on, edits are sent to servos that are already enabled. **Servos off** releases all channels and turns live control off; individual servo power controls are under Advanced. The robot may still complete a command already being transmitted when live control is switched off.

Use the joint selector, +/- buttons or up/down keys to adjust a pose; hold Shift for 5-degree keyboard nudges. The Both legs option can mirror the other leg. **Move together** nudges the linked hip/knee joints for crouch or the linked hip/ankle rolls for weight shift. These are kinematic starting points; check the physical direction and balance before using them on the robot. Fine-tune numeric values under **All joint values**. Save poses in the browser or use **Copy current** / **Copy all** to copy the eight calibrated joint angles in the order expected by firmware's `Pose`/`setPose`. Existing saved poses from the previous page are retained in the same browser and origin. Browser storage is tied to the URL and port: a different port or opening the old page as a file uses a different store.

The floor mode uses the free-body MuJoCo model, including gravity, sole contact and friction. **On stand** fixes the pelvis above the floor to inspect joint movement without balancing. The orange marker is the estimated center of mass; motor parts are colored by requested torque compared with the simulated motor limit. **Show torque** reveals the numeric table. These results are estimates, not measurements from the physical robot: servo backlash, actual loads and mounting, and most leg-to-leg collisions are not modeled. A joint's actual angle is not reported by the current firmware.

To build a static version, run `npm run build` and serve `dist/` from localhost or HTTPS. The app requires a secure browser context for Web Bluetooth; opening the HTML file directly does not run the bundled application. No physical robot is needed to use the simulation.
