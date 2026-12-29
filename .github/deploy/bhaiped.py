#!/usr/bin/python3
"""Restricted SSH receiver: atomically publish frontend + API, verify, or roll back."""

import fcntl
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory, TemporaryFile
from urllib.request import urlopen
from zipfile import ZipFile

ROOT = Path('/var/www/bhaiped')
SERVICE = 'bhaiped-library.service'
NODE = '/usr/bin/node'


def service(action):
    subprocess.run(['sudo', '-n', '/usr/bin/systemctl', action, SERVICE], check=True)


def healthy(revision):
    for _ in range(30):
        try:
            with urlopen('http://127.0.0.1:4174/api/health', timeout=2) as response:
                if json.load(response).get('revision') == revision:
                    with urlopen('http://127.0.0.1:4174/api/library', timeout=2) as library:
                        return isinstance(json.load(library).get('revision'), int)
        except (OSError, ValueError):
            pass
        time.sleep(0.5)
    return False


def switch(target):
    pending = ROOT / '.pending'
    pending.unlink(missing_ok=True)
    pending.symlink_to(target)
    pending.replace(ROOT / 'current')


def deploy():
    os.umask(0o022)
    os.chdir(ROOT)
    with open('.deploy.lock', 'a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        previous = (ROOT / 'current').resolve(strict=True)
        with TemporaryFile() as upload, TemporaryDirectory(prefix='.incoming-', dir=ROOT) as temporary:
            staging = Path(temporary)
            while chunk := sys.stdin.buffer.read(65536):
                if upload.tell() + len(chunk) > 32 * 1024**2:
                    sys.exit('Upload exceeds 32 MiB')
                upload.write(chunk)
            with ZipFile(upload) as archive:
                if sum(item.file_size for item in archive.infolist()) > 64 * 1024**2:
                    sys.exit('Release exceeds 64 MiB')
                names = archive.namelist()
                if len(names) != len(set(names)) or any(
                    PurePosixPath(name).is_absolute() or '..' in PurePosixPath(name).parts or '\\' in name
                    for name in names
                ):
                    sys.exit('Invalid archive paths')
                revision = archive.read('revision.txt').decode('ascii').strip()
                if not re.fullmatch('[a-f0-9]{40}', revision):
                    sys.exit('Invalid revision')
                archive.extractall(staging)
            for name in ('index.html', 'model/meshes.json', 'model/floor.xml', 'model/stand.xml',
                         '_server/start.js', '_server/storage.js', '_server/package.json'):
                if not (staging / name).is_file():
                    sys.exit(f'Missing {name}')
            for pattern in ('*.js', '*.wasm', '*.css'):
                if not any((staging / 'assets').glob(pattern)):
                    sys.exit(f'Missing {pattern}')
            for name in ('start.js', 'storage.js'):
                subprocess.run([NODE, '--check', str(staging / '_server' / name)], check=True)
            release = ROOT / ('release-' + revision)
            if release.exists():
                if previous != release:
                    sys.exit('Release already exists; refusing to overwrite it. Deploy a new commit.')
                service('restart')
                if not healthy(revision):
                    sys.exit('Existing release failed health check')
                print(f'Already serving {revision}; API healthy')
                return
            # Rename contents out of the temporary directory without deleting any older releases.
            release.mkdir()
            for path in staging.iterdir():
                path.rename(release / path.name)
        switch(release)
        try:
            service('restart')
            if not healthy(revision):
                raise RuntimeError('API did not become healthy')
        except Exception:
            switch(previous)
            service('restart' if (previous / '_server/start.js').exists() else 'stop')
            raise
        print(f'Published frontend + healthy API {revision}')


if __name__ == '__main__':
    deploy()
