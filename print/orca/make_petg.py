"""Write orca/settings/petg_filament.json: the PETG filament as a flat file for the Orca command line.
Usage: python3 orca/make_petg.py
The Orca preset "Generic PETG @Ender3V3SE" inherits from a system preset that the command line can't resolve (Orca 2.5 packs
them as .opc), so: this project's flat PLA file (it has every filament key) + every value the PETG preset sets + PETG's material
constants. Re-run after changing the preset in Orca."""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
PRESET = os.path.expanduser("~/.config/OrcaSlicer/user/default/filament/Generic PETG @Ender3V3SE.json")
fil = json.load(open(os.path.join(HERE, "settings", "filament.json")))
pet = json.load(open(PRESET))
for k, v in pet.items():
    if k not in ("from", "inherits", "version", "compatible_printers", "filament_extruder_variant", "filament_notes"):
        fil[k] = v
bed = pet["hot_plate_temp"]
for k in [k for k in fil if k.endswith("_plate_temp") or k.endswith("_plate_temp_initial_layer")]:
    fil[k] = bed                                   # same bed temperature whatever plate type is selected
fil.update({"name": pet["name"], "filament_type": ["PETG"], "filament_density": ["1.27"],
            "temperature_vitrification": ["70"],   # PETG glass transition; only used for Orca's warnings
            "nozzle_temperature_range_low": ["220"], "nozzle_temperature_range_high": ["260"]})
out = os.path.join(HERE, "settings", "petg_filament.json")
json.dump(fil, open(out, "w"), indent=1)
print(out, {k: fil[k][0] for k in ("nozzle_temperature", "hot_plate_temp", "fan_min_speed", "fan_max_speed", "overhang_fan_speed",
                                    "filament_flow_ratio", "filament_max_volumetric_speed", "filament_retraction_length")})
