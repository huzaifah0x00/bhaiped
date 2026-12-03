"""Resolve an Orca preset's `inherits` chain against the installed system profiles -> one flat JSON.
Usage: python3 orca/flatten.py <preset.json | system preset name> <kind: machine|process|filament> <out.json>"""
import json, os, sys, glob
SYS = os.environ.get("ORCA_SYS", os.path.expanduser("~/.config/OrcaSlicer/system"))  # a dir with unpacked vendor JSON folders
def find(name, kind):
    hits = glob.glob(f"{SYS}/*/{kind}/**/{glob.escape(name)}.json", recursive=True)
    if not hits: sys.exit(f"not found: {kind}/{name}")
    return hits[0]
def load(path, kind):
    d = json.load(open(path))
    parent = d.pop("inherits", "")
    base = load(find(parent, kind), kind) if parent else {}
    base.update(d)
    return base
src, kind, out = sys.argv[1:4]
d = load(src if os.path.exists(src) else find(src, kind), kind)
d.pop("instantiation", None); d["from"] = "User"
json.dump(d, open(out, "w"), indent=1)
print(out, len(d), "keys")
