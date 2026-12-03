#!/usr/bin/env python3
"""Builds the ZIP for the Chrome Web Store: only the files the extension needs.

Usage:  python3 tools/package.py   →  dist/justfits-<version>.zip
"""
import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INCLUDE = ["manifest.json", "icons", "src"]

version = json.loads((ROOT / "manifest.json").read_text())["version"]
out = ROOT / "dist" / f"justfits-{version}.zip"
out.parent.mkdir(exist_ok=True)

files = []
for entry in INCLUDE:
    path = ROOT / entry
    files += [path] if path.is_file() else sorted(p for p in path.rglob("*") if p.is_file())
files = [f for f in files if f.name not in (".DS_Store", "Thumbs.db")]

with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    for f in files:
        z.write(f, f.relative_to(ROOT).as_posix())

print(f"{out.relative_to(ROOT)}  ({len(files)} files, {out.stat().st_size // 1024} KB)")
