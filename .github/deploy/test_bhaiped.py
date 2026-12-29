import importlib.util
import io
import shutil
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest.mock import patch
from zipfile import ZipFile

spec = importlib.util.spec_from_file_location('receiver', Path(__file__).with_name('bhaiped.py'))
receiver = importlib.util.module_from_spec(spec)
spec.loader.exec_module(receiver)


def archive(revision, missing=None, extra=None):
    stream = io.BytesIO()
    files = {'revision.txt': revision, 'index.html': 'page',
             'model/meshes.json': '{}', 'model/floor.xml': '<mujoco/>', 'model/stand.xml': '<mujoco/>',
             'assets/a.js': '', 'assets/a.wasm': '', 'assets/a.css': '',
             '_server/start.js': '', '_server/storage.js': '', '_server/package.json': '{"type":"module"}'}
    if missing:
        del files[missing]
    if extra:
        files.update(extra)
    with ZipFile(stream, 'w') as zipfile:
        for name, value in files.items():
            zipfile.writestr(name, value)
    stream.seek(0)
    return io.TextIOWrapper(stream)


class Deployment(unittest.TestCase):
    def setUp(self):
        self.cwd = Path.cwd()
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.previous = self.root / ('release-' + 'a' * 40)
        self.previous.mkdir()
        (self.previous / '_server').mkdir()
        (self.previous / '_server/start.js').touch()
        (self.root / 'current').symlink_to(self.previous)
        self.revision = 'b' * 40

    def tearDown(self):
        receiver.os.chdir(self.cwd)
        self.temp.cleanup()

    def run_deploy(self, health=True, **kwargs):
        with patch.object(receiver, 'ROOT', self.root), patch.object(receiver, 'NODE', shutil.which('node')), \
                patch.object(receiver, 'service') as service, \
                patch.object(receiver, 'healthy', return_value=health), \
                patch('sys.stdin', archive(self.revision, **kwargs)), redirect_stdout(io.StringIO()):
            receiver.deploy()
        return service

    def test_success_and_repeat(self):
        self.run_deploy()
        self.assertEqual((self.root / 'current').resolve().name, 'release-' + self.revision)
        self.assertTrue(self.previous.exists())
        self.run_deploy()

    def test_failed_health_rolls_back(self):
        with self.assertRaises(RuntimeError):
            self.run_deploy(health=False)
        self.assertEqual((self.root / 'current').resolve(), self.previous)

    def test_invalid_archive_does_not_switch(self):
        for options in ({'missing': '_server/start.js'}, {'extra': {'../escape': 'bad'}}):
            with self.assertRaises(SystemExit):
                self.run_deploy(**options)
            self.assertEqual((self.root / 'current').resolve(), self.previous)


if __name__ == '__main__':
    unittest.main()
