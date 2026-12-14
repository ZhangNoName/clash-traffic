import plistlib
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import manage


class InstalledAppTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.system = Path(temp.name) / "system.app"
        self.user = Path(temp.name) / "user.app"
        paths = patch.multiple(manage, SYSTEM_APP=self.system, APP=self.user)
        paths.start()
        self.addCleanup(paths.stop)

    def install(self, app, version, build):
        contents = app / "Contents"
        contents.mkdir(parents=True, exist_ok=True)
        (contents / "Info.plist").write_bytes(plistlib.dumps({
            "CFBundleIdentifier": "local.clash-traffic.app",
            "CFBundleShortVersionString": version,
            "CFBundleVersion": str(build),
        }))

    def test_open_picks_latest_version_then_numeric_build(self):
        self.assertIsNone(manage.latest_app())
        self.install(self.user, "0.1.4", 12)
        self.assertEqual(manage.latest_app(), self.user)
        self.install(self.system, "0.2.0", 7)
        with patch("sys.argv", ["manage.py", "open"]), patch.object(manage, "run") as run:
            manage.main()
            run.assert_called_once_with(["/usr/bin/open", self.system])
        self.install(self.user, "0.2.0", 10)
        self.assertEqual(manage.latest_app(), self.user)
        self.install(self.system, "0.2.0", 10)
        self.assertEqual(manage.latest_app(), self.system)
        self.install(self.user, "0.10.0", 1)
        self.assertEqual(manage.latest_app(), self.user)

    def test_user_link_does_not_replace_or_remove_system_app(self):
        self.install(self.system, "0.2.0", 7)
        self.user.symlink_to(self.system)
        self.assertEqual(manage.latest_app(), self.system)
        manage.remove_user_app()
        self.assertFalse(self.user.is_symlink())
        self.assertEqual(manage.latest_app(), self.system)
        self.user.symlink_to(self.system)
        manage.make_app()
        self.assertFalse(self.user.is_symlink())
        self.assertEqual(manage.latest_app(), self.system)
        self.assertFalse((self.system / "Contents/MacOS/launcher").exists())
