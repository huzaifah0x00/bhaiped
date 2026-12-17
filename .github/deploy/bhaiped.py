#!/usr/bin/python3
"""Forced SSH command on the droplet. Accept one ZIP of servo-control/dist on stdin."""

import fcntl
import os
import re
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryFile
from zipfile import ZipFile


def deploy():
    os.umask(0o022)
    os.chdir("/var/www/bhaiped")
    lock = open(".deploy.lock", "a")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    current = Path("current")
    previous = current.resolve()
    staging = Path(".incoming")
    if staging.exists():
        shutil.rmtree(staging)

    with TemporaryFile() as upload:
        while chunk := sys.stdin.buffer.read(65536):
            if upload.tell() + len(chunk) > 32 * 1024**2:
                sys.exit("Upload exceeds 32 MiB")
            upload.write(chunk)
        with ZipFile(upload) as archive:
            if sum(item.file_size for item in archive.infolist()) > 64 * 1024**2:
                sys.exit("Release exceeds 64 MiB")
            revision = archive.read("revision.txt").decode("ascii").strip()
            if not re.fullmatch("[a-f0-9]{40}", revision):
                sys.exit("Invalid revision")
            release = Path("release-" + revision)
            if previous == release.absolute():
                print(f"Already serving {revision}")
                return
            staging.mkdir()
            # ZipFile extracts links as ordinary files and strips parent components.
            archive.extractall(staging)

    for name in ("index.html", "model/meshes.json", "model/floor.xml", "model/stand.xml"):
        if not (staging / name).is_file():
            sys.exit(f"Missing {name}")
    for pattern in ("*.js", "*.wasm", "*.css"):
        if not any((staging / "assets").glob(pattern)):
            sys.exit(f"Missing {pattern}")

    if release.exists():
        shutil.rmtree(release)
    staging.rename(release)
    pending = Path(".pending")
    pending.unlink(missing_ok=True)
    pending.symlink_to(release)
    pending.replace(current)
    print(f"Published {revision}")
    for path in Path.cwd().glob("release-*"):
        if path not in (previous, release.absolute()):
            shutil.rmtree(path)


if __name__ == "__main__":
    deploy()
