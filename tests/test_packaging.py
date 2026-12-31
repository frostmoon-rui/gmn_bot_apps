"""Offline packaging checks without downloading Electron or signing keys."""
import json
import re
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch
from xml.etree import ElementTree

from tools import web

ROOT = Path(__file__).resolve().parents[1]


class PackagingTests(unittest.TestCase):
    def test_web_package_only_contains_the_launcher(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(web, "OUT", Path(tmp)):
            web.build()
            self.assertEqual((web.OUT/"GMN-Panel.html").read_bytes(), (ROOT/"web/index.html").read_bytes())
            with zipfile.ZipFile(web.OUT/"GMN-Panel-Web.zip") as z:
                self.assertIsNone(z.testzip())
                self.assertEqual(set(z.namelist()), {
                    "index.html", "panel.png", "manifest.webmanifest", "sw.js", "register.js",
                })
                manifest = json.loads(z.read("manifest.webmanifest"))
                self.assertEqual(manifest["scope"], "./")
                self.assertEqual(manifest["display"], "standalone")
                self.assertIn(manifest["start_url"].removeprefix("./"), z.namelist())
                worker = z.read("sw.js").decode()
                self.assertIn("!resources.includes(url)", worker)
                self.assertIn("request.method !== 'GET'", worker)
                self.assertNotIn("/api/", worker)

    def test_release_versions_match(self):
        version = json.loads((ROOT/"desktop/package.json").read_text())["version"]
        manifest = ElementTree.parse(ROOT/"android/AndroidManifest.xml").getroot()
        ns = "{http://schemas.android.com/apk/res/android}"
        self.assertEqual(version, manifest.attrib[ns+"versionName"])
        self.assertGreaterEqual(int(manifest.attrib[ns+"versionCode"]), 3)
        self.assertEqual(manifest.find("application").attrib[ns+"icon"], "@mipmap/panel")
        self.assertRegex(version, re.compile(r"^\d+\.\d+\.\d+$"))

    def test_linux_desktop_dependencies(self):
        source = (ROOT/"tools/linux.py").read_text()
        self.assertIn("libx11-xcb1", source)
        self.assertIn("libX11-xcb.so.1()(64bit)", source)
        self.assertIn("Exec=/opt/gmn-panel/GMN-Panel", source)
        self.assertNotIn("--no-sandbox", source)

    def test_per_user_windows_install(self):
        script = (ROOT/"packaging/windows.nsi").read_text()
        self.assertIn("RequestExecutionLevel user", script)
        self.assertIn("IsNativeARM64", script)
        self.assertIn("IsNativeAMD64", script)
        self.assertNotIn("RMDir /r", script)
        self.assertNotIn("HKLM", script)
        self.assertNotIn("RunOnce", script)
