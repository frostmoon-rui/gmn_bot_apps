# GMN Bot Apps

Cross-platform clients for [GMN Bot](https://github.com/frostmoon-rui/gmn_bot) and its standalone web management backend [Pi GMN Panel](https://github.com/frostmoon-rui/pi-gmn-panel), built by frostmoon-rui.

Run one bot and management panel on a Raspberry Pi or Linux host, then open the same dashboard from a phone, laptop, or desktop shell without starting a second bot or QQ session.

## What is implemented (v0.1.0)

| Target | Source | Packaging & security model |
| --- | --- | --- |
| Single-file Web launcher | [`web/index.html`](web/index.html) | Strict CSP (`default-src 'none'`), validates panel origin (`https://` externally, explicit warning for trusted LAN `http://`), remembers up to 4 origins locally. |
| Desktop shell (Linux / Windows / macOS, x64 & ARM64) | [`desktop/main.cjs`](desktop/main.cjs), [`tools/desktop.py`](tools/desktop.py) | Sandboxed Electron shell (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`), pinned to the selected origin, blocks downloads, permissions, and popups, built from SHA-256 verified upstream Electron `v45.8.3` archives ([`tools/electron.sha256`](tools/electron.sha256)). |
| Android WebView APK | [`android/Main.java`](android/Main.java), [`android/AndroidManifest.xml`](android/AndroidManifest.xml), [`tools/android.py`](tools/android.py) | Minimum API 26 / target API 35, disables file/content access, third-party cookies, and mixed content, pins navigation to one validated origin, and keeps signing keys outside the checkout. |

## Connect to an existing panel

Open the HTML file, install the APK, or extract the entire desktop archive and run GMN Panel. On macOS the wrapper is unsigned and not notarized. On 32-bit systems use the HTML launcher in a compatible browser.

Enter the server origin, including the port. For example, use https://panel.example.org on a private HTTPS gateway. If local name resolution fails, use the host's LAN address instead. HTTP on a trusted LAN requires a second confirmation and sends the login in clear text. Do not expose an HTTP panel to the public internet.

Sign in on the panel. Available features depend on the host. A saved address is optional. Forgetting an address does not end a session. Sign out on shared devices. On desktop, use Ctrl+L or Cmd+L to change hosts, or Clear sessions to erase local session data. On Android use Back to return to the launcher.

## Local build and verification

Build artifacts are generated under `dist/` (ignored by Git):

```sh
# 1. Verify source security invariants and desktop script syntax
python3 -m unittest discover -s tests -q
node --check desktop/main.cjs
node --test tests/launcher.test.cjs

# 2. Copy the standalone browser client and pack desktop archives (requires a local download cache directory)
mkdir -p dist
cp web/index.html dist/GMN-Panel.html
python3 tools/desktop.py /path/to/electron-cache

# 3. Build a signed Android APK (signing keystore must live outside this checkout)
GMN_SIGN_PASS="..." python3 tools/android.py /path/to/android-platform /path/to/build-tools /path/outside/repo/release.jks

# 4. Verify all built archives in dist/ and generate dist/SHA256SUMS.txt
python3 tests/verify.py
```

## Roadmap & architecture boundaries

- **M1 (Done in v0.1.0):** Cross-platform origin-pinned Web / Electron / Android launcher shells connecting to [Pi GMN Panel](https://github.com/frostmoon-rui/pi-gmn-panel).
- **M2. Owner controls & gateway:** Scoped device enrollment, revocation, idempotent mutations, and audit receipts.
- **M3. Native UX & signed releases:** Automated reproducible releases and optional tray/push integrations.
- **M4. Optional host management:** Keep process restarts and privileged host controls isolated behind explicit allowlists.

See [gateway boundaries](GATEWAY.md). The bot ([`gmn_bot`](https://github.com/frostmoon-rui/gmn_bot)), [autonomy engine](https://github.com/frostmoon-rui/gmn_bot_autonomy), [management panel](https://github.com/frostmoon-rui/pi-gmn-panel), and [Pi deployment hub](https://github.com/frostmoon-rui/raspberry-pi-linux) remain independent repositories.
