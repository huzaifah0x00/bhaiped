# Biped firmware uploads

- When asked to upload firmware to the powered biped, run `./tools/upload-ota.sh` from `firmware/`. The script builds first, joins the saved `biped-ota` hotspot, uploads over Wi-Fi, and restores the laptop’s previous Wi-Fi connection. No manual network switch is needed.
- Use USB for a board’s first flash or to recover a board that cannot accept OTA uploads. See [README.md](README.md#firmware) for setup.
- A successful upload reboots the biped with its servo outputs off. Keep it supported during flashing.
