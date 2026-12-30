"""Exercise native launch policies without a device or release credentials."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


class NativeTests(unittest.TestCase):
    @unittest.skipUnless(shutil.which("javac") and shutil.which("java"), "JDK needed")
    def test_android_navigation_policy(self):
        with tempfile.TemporaryDirectory() as folder:
            harness = Path(folder, "Check.java")
            harness.write_text("""
package com.frostmoonrui.gmnpanel;
public class Check {
    public static void main(String[] args) {
        for (String value: new String[]{"http://127.example.org", "http://10.local.example",
                "http://host.example", "https://panel.example:99999", "https://panel.example:0",
                "http://example@host.local", "https://launcher.invalid", "file:///test",
                "https://panel.example/path", "https://panel.example/?q"}) {
            if (PanelOrigin.initial(PanelOrigin.parse(value))) throw new AssertionError(value);
        }
        for (String value: new String[]{"http://host.local:8790", "http://[::1]/",
                "http://127.0.0.1/", "https://panel.example"}) {
            if (!PanelOrigin.initial(PanelOrigin.parse(value))) throw new AssertionError(value);
        }
        java.net.URI pinned = PanelOrigin.parse("https://panel.example");
        if (!PanelOrigin.same(pinned, PanelOrigin.parse("https://PANEL.example:443/login")) ||
                PanelOrigin.same(pinned, PanelOrigin.parse("http://panel.example")) ||
                PanelOrigin.same(pinned, PanelOrigin.parse("https://panel.example.other")) ||
                PanelOrigin.same(pinned, PanelOrigin.parse("https://panel.example:444"))) {
            throw new AssertionError("Origin pin changed");
        }
    }
}
""", encoding="utf8")
            subprocess.run(["javac", "-d", folder, ROOT/"android/PanelOrigin.java", harness], check=True)
            subprocess.run(["java", "-cp", folder, "com.frostmoonrui.gmnpanel.Check"], check=True)

    @unittest.skipUnless(sys.platform.startswith("linux") and shutil.which("cc"), "Linux C harness")
    def test_bundle_paths_and_process_environment(self):
        with tempfile.TemporaryDirectory() as folder:
            temp = Path(folder)
            header = temp/"mach-o/dyld.h"
            header.parent.mkdir()
            header.write_text("""
#include <stdint.h>
#include <unistd.h>
static int _NSGetExecutablePath(char *out, uint32_t *size) {
    ssize_t count = readlink("/proc/self/exe", out, *size);
    if (count < 0 || count >= *size) return -1;
    out[count] = 0;
    return 0;
}
""", encoding="utf8")
            exe = temp/"Panel Test.app/Contents/MacOS/Panel"
            exe.parent.mkdir(parents=True)
            resources = exe.parent.parent/"Resources"
            runtime = resources/"Electron.app/Contents/MacOS/Electron"
            runtime.parent.mkdir(parents=True)
            client = resources/"client"
            client.mkdir()
            subprocess.run(["cc", "-I", temp, "-Wall", "-Werror", ROOT/"packaging/launcher.c",
                            "-o", exe], check=True)
            runtime.write_text('#!/bin/sh\n[ -z "$NODE_OPTIONS$NODE_PATH$ELECTRON_RUN_AS_NODE" ] || exit 2\n'
                               'printf "%s" "$1"\n', encoding="utf8")
            runtime.chmod(0o700)
            env = dict(os.environ, NODE_OPTIONS="fixture", NODE_PATH="fixture", ELECTRON_RUN_AS_NODE="1")
            self.assertEqual(subprocess.check_output([exe], env=env, text=True), str(client))
            client.rmdir()
            client.symlink_to(temp, target_is_directory=True)
            self.assertEqual(subprocess.run([exe]).returncode, 1)
