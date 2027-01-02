"""Cross-language security & robustness regression tests for C, Java, Electron, Web, and packaging."""

from __future__ import annotations

import io
import re
import shutil
import subprocess
import tempfile
import unittest
import zipfile
from pathlib import Path

from tools import linux as linux_tool
from tools import windows as windows_tool

ROOT = Path(__file__).resolve().parent.parent


class NativeCLauncherHardeningTests(unittest.TestCase):
    def test_launcher_c_canonicalizes_symlinks_clears_node_env_and_guards_truncation(self):
        c_src = (ROOT / "packaging" / "launcher.c").read_text(encoding="utf-8")
        # Must canonicalize executable, runtime, and client directory with realpath()
        self.assertGreaterEqual(c_src.count("realpath("), 2)
        self.assertGreaterEqual(c_src.count("resource("), 3)
        # Explicitly null-terminates buffer after _NSGetExecutablePath and requires absolute paths
        self.assertIn("path[sizeof(path) - 1] = '\\0';", c_src)
        self.assertIn("runtime[0] != '/' || client[0] != '/'", c_src)
        # Must strip Electron / Node code-execution environment variables before exec
        for env_name in (
            "ELECTRON_RUN_AS_NODE",
            "ELECTRON_NO_ASAR",
            "NODE_OPTIONS",
            "NODE_PATH",
            "NODE_REPL_EXTERNAL_MODULE",
            "ELECTRON_DISABLE_SECURITY_WARNINGS",
        ):
            self.assertIn(f'unsetenv("{env_name}")', c_src)
        # Must pass canonical client path to execl() with NULL terminator
        self.assertRegex(c_src, r"execl\(\s*runtime\s*,\s*runtime\s*,\s*client\s*,\s*\(char\s*\*\)NULL\s*\)")
        # Must avoid unsafe strcpy/strcat/sprintf/system
        for banned in ("strcpy(", "strcat(", "sprintf(", "gets(", "system(", "popen("):
            self.assertNotIn(banned, c_src)
        # Must check snprintf truncation against PATH_MAX, verify file types, and emit stderr errors
        self.assertIn("snprintf(target, PATH_MAX,", c_src)
        self.assertIn("n <= 0 || n >= PATH_MAX", c_src)
        self.assertIn("S_ISREG(st.st_mode)", c_src)
        self.assertIn("S_ISDIR(st.st_mode)", c_src)
        self.assertIn("fprintf(stderr,", c_src)
        self.assertIn("int main(void)", c_src)


class AndroidJavaHardeningTests(unittest.TestCase):
    @staticmethod
    def _py_mirror_panel_origin_local(host: str) -> bool:
        """Exact mirror of PanelOrigin.local() to verify RFC 6761, mDNS, and RFC 1918 edge vectors."""
        h = host.lower()
        if h in {"localhost", "[::1]"}:
            return True
        if re.fullmatch(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:local|localhost)", h):
            return True
        parts = h.split(".")
        if len(parts) != 4:
            return False
        octets = []
        for p in parts:
            if not re.fullmatch(r"0|[1-9][0-9]{0,2}", p):
                return False
            val = int(p)
            if val > 255:
                return False
            octets.append(val)
        a, b = octets[0], octets[1]
        return a in (10, 127) or (a == 192 and b == 168) or (a == 172 and 16 <= b <= 31)

    def test_android_java_blocks_fake_ip_prefix_domains_and_hardens_webview(self):
        origin_java = (ROOT / "android" / "PanelOrigin.java").read_text(encoding="utf-8")
        main_java = (ROOT / "android" / "Main.java").read_text(encoding="utf-8")
        combined = origin_java + "\n" + main_java

        for bad_regex in ("10[.].+", "127[.].+", "192[.]168[.].+", "3[01])[.].+", 'endsWith(".local")'):
            self.assertNotIn(bad_regex, combined)
        self.assertIn("toLowerCase(Locale.ROOT)", origin_java)
        self.assertIn("(?:local|localhost)", origin_java)

        for setting in (
            "WebView.setWebContentsDebuggingEnabled(false)",
            "setAllowFileAccess(false)",
            "setAllowContentAccess(false)",
            "setAllowFileAccessFromFileURLs(false)",
            "setAllowUniversalAccessFromFileURLs(false)",
            "setSupportMultipleWindows(false)",
            "setJavaScriptCanOpenWindowsAutomatically(false)",
            "setGeolocationEnabled(false)",
            "setSaveFormData(false)",
            "setSafeBrowsingEnabled(true)",
            "MIXED_CONTENT_NEVER_ALLOW",
            "setAcceptThirdPartyCookies(view,false)",
            "onRenderProcessGone",
            "onReceivedHttpError",
            "import android.net.http.SslError;",
            "onReceivedSslError",
            "handler.cancel();",
            "TLS certificate validation failed",
            "PanelOrigin.errorHtml",
        ):
            self.assertIn(setting, main_java)
        self.assertNotIn("handler.proceed", main_java)
        self.assertIn("HTTP/2", origin_java)
        self.assertIn("TLS", origin_java)

        for good in (
            "localhost",
            "panel.localhost",
            "pi.gmn.localhost",
            "pi.local",
            "[::1]",
            "127.0.0.1",
            "10.0.0.4",
            "172.16.5.9",
            "172.31.255.254",
            "192.168.1.20",
        ):
            self.assertTrue(self._py_mirror_panel_origin_local(good), good)
        for bad in (
            "10.attacker.org",
            "10.1.1.1.evil.org",
            "127.evil.com",
            "192.168.evil.net",
            "172.32.0.1",
            "172.15.0.1",
            "10.256.0.1",
            "10.01.0.1",
            ".localhost",
            ".local",
            "..local",
            "-bad.local",
            "localhost.evil.org",
        ):
            self.assertFalse(self._py_mirror_panel_origin_local(bad), bad)

    @unittest.skipUnless(shutil.which("javac") and shutil.which("java"), "JDK needed")
    def test_panel_origin_java_bytecode_blocks_bare_dot_local_and_allows_rfc6761(self):
        with tempfile.TemporaryDirectory() as folder:
            harness = Path(folder, "AdversarialOriginCheck.java")
            harness.write_text(
                """
package com.frostmoonrui.gmnpanel;
public class AdversarialOriginCheck {
    public static void main(String[] args) {
        for (String bad : new String[]{
            "http://.local", "http://..local", "http://.localhost", "http://-bad.local",
            "http://10.256.0.1", "http://10.01.0.1", "http://172.32.0.1"
        }) {
            if (PanelOrigin.initial(PanelOrigin.parse(bad))) throw new AssertionError(bad);
        }
        for (String good : new String[]{
            "http://panel.localhost:8790", "http://pi.gmn.localhost/", "http://host.local:8790"
        }) {
            if (!PanelOrigin.initial(PanelOrigin.parse(good))) throw new AssertionError(good);
        }
        java.net.URI valid = PanelOrigin.parse("https://panel.example.org:8443");
        String html = PanelOrigin.errorHtml(valid, "<script>alert('xss')</script> \\" onclick=x", 502);
        if (html.contains("<script>alert")) throw new AssertionError("Unescaped script tag in Android errorHtml");
        if (!html.contains("&lt;script&gt;alert(&#39;xss&#39;)&lt;/script&gt;")) throw new AssertionError("Missing escaped reason");
        if (!html.contains("href=\\"https://panel.example.org:8443/\\"")) throw new AssertionError("Missing pinned retry href");
        if (!html.contains("default-src 'none'")) throw new AssertionError("Missing strict CSP in Android errorHtml");
        String fallback = PanelOrigin.errorHtml(null, "offline", -2);
        if (!fallback.contains("href=\\"https://launcher.invalid/\\"")) throw new AssertionError("Null origin must fallback safely");
    }
}
""",
                encoding="utf-8",
            )
            subprocess.run(["javac", "-d", folder, str(ROOT / "android/PanelOrigin.java"), str(harness)], check=True)
            subprocess.run(["java", "-cp", folder, "com.frostmoonrui.gmnpanel.AdversarialOriginCheck"], check=True)


class PackagingZipSlipAndQuotingHardeningTests(unittest.TestCase):
    def _make_zip_bytes(self, member_name: str, payload: bytes = b"x") -> zipfile.ZipFile:
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr(member_name, payload)
        buf.seek(0)
        return zipfile.ZipFile(buf, "r")

    def test_linux_and_windows_packagers_block_zip_slip_entries(self):
        for evil_entry in ("../escape.txt", "GMN Panel/../../outside.dll", "/etc/passwd", "\\Windows\\win.ini", "C:evil.exe"):
            with tempfile.TemporaryDirectory() as td:
                dest = Path(td)
                with self._make_zip_bytes(evil_entry) as zf:
                    with self.assertRaises(ValueError):
                        linux_tool._safe_extract(zf, dest)
                with self._make_zip_bytes(evil_entry) as zf:
                    with self.assertRaises(ValueError):
                        windows_tool._safe_extract(zf, dest)

    def test_linux_and_windows_packagers_reject_invalid_arch_and_unsafe_rpm_paths(self):
        with tempfile.TemporaryDirectory() as td:
            work = Path(td)
            with self.assertRaises(ValueError):
                linux_tool.stage(work, "mips64;rm -rf /")
            with self.assertRaises(ValueError):
                windows_tool.build("x86 && calc.exe")
            with self.assertRaises(ValueError):
                linux_tool.rpm(work, Path("/tmp/bad%macro"), "x86_64")
            with self.assertRaises(ValueError):
                linux_tool.rpm(work, Path("/tmp/clean"), "bad_arch")
            with self.assertRaises(ValueError):
                linux_tool.deb(work, Path("/tmp/clean"), "i386")

    def test_macos_packaging_script_pins_exact_version_and_strict_mode(self):
        sh = (ROOT / "packaging" / "macos.sh").read_text(encoding="utf-8")
        self.assertIn("set -euo pipefail", sh)
        self.assertIn("^[0-9]+\\.[0-9]+\\.[0-9]+$", sh)
        self.assertIn('"GMN-Panel-$version-macOS-$1.dmg" "GMN-Panel-$version-macOS-$1.pkg"', sh)
        self.assertNotIn("GMN-Panel-*-", sh)

    def test_all_hardened_cross_platform_files_exist_and_use_pure_lf(self):
        targets = (
            ".gitattributes",
            "packaging/launcher.c",
            "packaging/macos.sh",
            "desktop/main.cjs",
            "android/PanelOrigin.java",
            "android/Main.java",
            "web/index.html",
            "tools/linux.py",
            "tools/windows.py",
            "tests/launcher.test.cjs",
            "tests/test_cross_platform_hardening.py",
        )
        for rel in targets:
            path = ROOT / rel
            self.assertTrue(path.is_file(), rel)
            self.assertNotIn(b"\r", path.read_bytes(), f"{rel} must use pure LF line endings")

    def test_qr_image_and_api_subresources_remain_compatible_on_android_and_web(self):
        main_java = (ROOT / "android" / "Main.java").read_text(encoding="utf-8")
        # All navigation/error overrides must guard main frame so /api/qq/qr/image polls never tear down the panel.
        self.assertGreaterEqual(main_java.count("req.isForMainFrame()"), 3)
        self.assertIn("setJavaScriptEnabled(true)", main_java)
        self.assertIn("setDomStorageEnabled(true)", main_java)
        self.assertIn("setBackgroundColor(0xff0c101b)", main_java)
        self.assertNotIn("LOAD_CACHE_ONLY", main_java)
        self.assertNotIn("LOAD_CACHE_ELSE_NETWORK", main_java)

        # Web launcher hands off directly to panel origin without intercepting panel API CSP/cache.
        launcher_html = (ROOT / "web" / "index.html").read_text(encoding="utf-8")
        self.assertIn('location.assign(host+"/")', launcher_html)
        self.assertIn("cache:\"no-store\"", launcher_html)
        self.assertIn('"pagehide"', launcher_html)
        self.assertIn("HTTP/2", launcher_html)
        web_py = (ROOT / "tools" / "web.py").read_text(encoding="utf-8")
        self.assertIn("const assets = ['index.html', 'panel.png', 'manifest.webmanifest', 'register.js'];", web_py)
        self.assertNotIn("/api/", web_py)


if __name__ == "__main__":
    unittest.main()
