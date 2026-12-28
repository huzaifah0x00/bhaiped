"""Run a named CMA-ES stage from its archived input without replacing results."""

import argparse
import json
from pathlib import Path

from stride import HERE, optimize


def recipe(stage, name):
    if not name or Path(name).name != name or name in (".", ".."):
        raise ValueError("Choose a single new directory name")
    saved = HERE / "gaits"
    data = json.loads((saved / "recipes.json").read_text())[stage]
    data["name"] = name
    if data["init"]:
        data["init"] = str(
            saved / "sources" / Path(data["init"]).relative_to("runs/stride")
        )
    return argparse.Namespace(
        **{"mode": "original", "stock": False, "slew": 240, "pwm": False, **data}
    )


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("stage")
    ap.add_argument("name")
    a = ap.parse_args()
    optimize(recipe(a.stage, a.name))
