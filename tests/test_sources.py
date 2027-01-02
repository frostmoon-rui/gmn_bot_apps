"""Offline source integrity, security invariant, and hygiene checks for GMN Bot Apps."""

from __future__ import annotations

import hashlib
import json
import re
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class ClientSourceTests(unittest.TestCase):
    def test_web_launcher_enforces_csp_and_https_origin_rules(self):
        html = (ROOT / 'web' / 'index.html').read_text(encoding='utf-8')
        self.assertIn("default-src 'none'", html)
        self.assertIn("form-action 'none'", html)
        self.assertIn("connect-src https: http:", html)
        self.assertIn('function panelOrigin(', html)
        self.assertIn('async function runProbe(', html)
        self.assertIn('"pagehide"', html)
        self.assertIn('HTTP/2', html)
        self.assertIn('Use HTTPS outside your private network.', html)
        # Zero external CDN stylesheets or scripts
        self.assertIsNone(re.search(r'<(?:script|link)[^>]+https?://', html, re.IGNORECASE))

    def test_desktop_shell_keeps_electron_sandbox_hardening(self):
        main_js = (ROOT / 'desktop' / 'main.cjs').read_text(encoding='utf-8')
        for required in (
            'sandbox:true',
            'contextIsolation:true',
            'nodeIntegration:false',
            'webviewTag:false',
            'setWindowOpenHandler',
            'will-download',
            'clampWindowBounds',
            'buildErrorPage',
            'isSafeExternalHttps',
            'resolveShortcutAction',
            'will-frame-navigate',
        ):
            self.assertIn(required, main_js)

        pkg = json.loads((ROOT / 'desktop' / 'package.json').read_text(encoding='utf-8'))
        self.assertEqual(pkg['main'], 'main.cjs')
        self.assertTrue(pkg['private'])

    def test_android_manifest_and_webview_hardening(self):
        manifest = ET.fromstring((ROOT / 'android' / 'AndroidManifest.xml').read_text(encoding='utf-8'))
        self.assertEqual(manifest.attrib.get('package'), 'com.frostmoonrui.gmnpanel')
        java = (ROOT / 'android' / 'Main.java').read_text(encoding='utf-8')
        for required in (
            'setAllowFileAccess(false)',
            'setAllowContentAccess(false)',
            'MIXED_CONTENT_NEVER_ALLOW',
            'setAcceptThirdPartyCookies(view,false)',
            'onReceivedHttpError',
            'onReceivedSslError',
            'handler.cancel()',
        ):
            self.assertIn(required, java)
        self.assertNotIn('handler.proceed', java)

    def test_electron_checksum_table_has_all_six_targets(self):
        lines = [ln.strip() for ln in (ROOT / 'tools' / 'electron.sha256').read_text(encoding='utf-8').splitlines() if ln.strip()]
        self.assertEqual(len(lines), 6)
        targets = set()
        for line in lines:
            self.assertRegex(line, r'^[0-9a-f]{64} \*electron-v\d+\.\d+\.\d+-(darwin|linux|win32)-(arm64|x64)\.zip$')
            targets.add(line.split('*')[1].split('-', 2)[2].removesuffix('.zip'))
        self.assertEqual(
            targets,
            {'darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64'},
        )

    def test_no_secrets_private_ids_or_han_in_tracked_sources(self):
        universal_forbidden = re.compile(
            r'(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,}|'
            r'github_pat_[0-9A-Za-z_]{20,}|AKIA[0-9A-Z]{16}|'
            r'-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----|'
            r'[A-Za-z]:\\Users\\[^\s"\'<>]+|/home/[A-Za-z0-9._-]+/|'
            r'[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff])'
        )
        private_lan = re.compile(
            r'\b(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}\b'
        )
        for path in sorted(ROOT.rglob('*')):
            if not path.is_file() or '.git' in path.parts or 'dist' in path.parts or '__pycache__' in path.parts:
                continue
            if path.name == 'test_sources.py':
                continue
            # Verify the two binary icons by digest instead of decoding them as UTF-8.
            icons = {
                'panel.ico': '841d26fe4032bb6523db74a62bc3d592165021b60f7def393533dc2f7331133c',
                'panel.png': '627b9ef0445ec67d26c7c22aafb4d81a49bd15d32e8f0fadeb962b0d128dc94b',
            }
            if path.parent == ROOT / 'packaging' and path.name in icons:
                self.assertEqual(hashlib.sha256(path.read_bytes()).hexdigest(), icons[path.name])
                continue
            text = path.read_text(encoding='utf-8', errors='ignore')
            self.assertIsNone(universal_forbidden.search(text), f'Unexpected secret/private/non-English content in {path}')
            if 'tests' not in path.parts:
                self.assertIsNone(private_lan.search(text), f'Unexpected RFC 1918 private IP in {path}')

    def test_ci_signing_and_source_tests_use_pure_lf(self):
        for rel in ('.github/workflows/check.yml', 'SIGNING.md', 'tests/test_sources.py'):
            target = ROOT / rel
            self.assertTrue(target.is_file(), f'Missing expected file: {rel}')
            self.assertNotIn(b'\r', target.read_bytes(), f'{rel} must use pure LF line endings')

    def test_web_and_desktop_sources_contain_no_private_hosts_or_credentials(self):
        forbidden = re.compile(
            r'192\.168\.\d{1,3}\.\d{1,3}|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|'
            r'172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|'
            r'AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z_-]{16,}|ghp_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|'
            r'bearer\s+[A-Za-z0-9._~+/=-]{16,}|'
            r'password\s*[:=]\s*\S+',
            re.IGNORECASE,
        )
        for rel in ('web/index.html', 'desktop/main.cjs', 'desktop/package.json'):
            text = (ROOT / rel).read_text(encoding='utf-8')
            match = forbidden.search(text)
            self.assertIsNone(match, f'Hardcoded private host or credential in {rel}: {match}')


if __name__ == '__main__':
    unittest.main()
