#!/usr/bin/env python3
"""Stage the v7 CAD meshes and MuJoCo scenes for the browser."""
import shutil
from pathlib import Path

web_app = Path(__file__).resolve().parents[1]
shutil.copytree(web_app / 'model-v7', web_app / 'public' / 'model', dirs_exist_ok=True)
print('Prepared the v7 CAD meshes and both MuJoCo scenes')
