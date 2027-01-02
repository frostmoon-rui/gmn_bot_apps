# GMN Bot Apps

Cross-platform clients for [GMN Bot](https://github.com/frostmoon-rui/gmn_bot) and its standalone web management backend [Pi GMN Panel](https://github.com/frostmoon-rui/pi-gmn-panel), built by frostmoon-rui.

Run one bot and management panel on a Raspberry Pi or Linux host, then open the same dashboard from a phone, laptop, or desktop shell without starting a second bot or QQ session.

## What is implemented (v0.2.0)

| Target | Source | Packaging & security model |
| --- | --- | --- |
| Single-file Web launcher | [`web/index.html`](web/index.html) | Strict CSP (`default-src 'none'`, zero external CDN), validates panel origin (`https://` externally, RFC 6761 `*.localhost` / trusted LAN `http://` with explicit warning), offline-safe connectivity probe (aborted cleanly on `pagehide`) with Cloudflare Access/Tunnel (including HTTP/2) troubleshooting and one-click retry, remembers up to 4 origins locally. |
| Desktop shell (Linux / Windows / macOS, x64 & ARM64) | [`desktop/main.cjs`](desktop/main.cjs), [`tools/desktop.py`](tools/desktop.py) | Sandboxed Electron shell (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`), persists window bounds with multi-display work-area clamping, renders local zero-JS diagnostic & retry pages on `did-fail-load` / timeout / HTTP 502–504 (with `F5` retrying `origin + "/"` on error pages and `CmdOrCtrl+0/=/−` zoom shortcuts), keeps navigation strictly pinned to the chosen origin (handing validated external `https://` links safely to the OS browser), blocks downloads, permissions, and popups, and builds from SHA-256 verified upstream Electron `v45.8.3` archives ([`tools/electron.sha256`](tools/electron.sha256)). |
| Android WebView APK | [`android/Main.java`](android/Main.java), [`android/PanelOrigin.java`](android/PanelOrigin.java), [`android/AndroidManifest.xml`](android/AndroidManifest.xml), [`tools/android.py`](tools/android.py) | Minimum API 26 / target API 35, disables debugging, file/content access, multi-window, geolocation, third-party cookies, and mixed content, strictly cancels TLS errors (`onReceivedSslError` -> `handler.cancel()`) and renders a local HTML-escaped diagnostic page on TLS failures, `onReceivedError`, and HTTP 502–504 `onReceivedHttpError`, pins navigation to one validated origin, and keeps signing keys outside the checkout. |
| macOS native bundle wrapper | [`packaging/launcher.c`](packaging/launcher.c), [`packaging/macos.sh`](packaging/macos.sh) | Canonicalizes executable, Electron runtime (`S_ISREG`), and client directory (`S_ISDIR`) with `realpath()`, ignores untrusted `argv`, strips `ELECTRON_*`/`NODE_*` injection variables, and prints diagnostic errors to `stderr`. |

## Installation

| Platform | Choose one installer for your CPU | Updating and removing |
| --- | --- | --- |
| Windows | Run the matching x64 or ARM64 Setup EXE. Find GMN Panel in Start. | Close the app and rerun Setup to update. Remove via Installed apps. No administrator privileges or startup entry. |
| Debian / Ubuntu | Use apt with the local amd64 or arm64 DEB file. | Install a newer DEB in place. Remove with `sudo apt remove gmn-panel`. |
| Fedora | Use dnf with the local x86_64 or aarch64 RPM file. | Install the newer RPM and remove with `sudo dnf remove gmn-panel`. |
| macOS | Use the Intel x64 or Apple silicon arm64 DMG to drag the app into Applications, or use the PKG for a system installation. | Quit and replace the bundle. Move GMN Panel from Applications to Trash to remove. |
| Android | Install GMN-Panel.apk on Android 8 or later with a current WebView. | Updates require the same signing key. Uninstall in Android Settings. |
| Browser | Open GMN-Panel.html directly, or serve the extracted GMN-Panel-Web.zip in its own directory on HTTPS and select Install in a compatible browser. | Only the hosted launcher supports offline startup. The dashboard still requires a connection. Remove the app and clear its site data in the browser. |

Desktop packages are development builds. Windows installers lack Authenticode signatures. The Mac installer has no Developer ID or notarization. macOS may block installation. Linux needs a graphical session and Chromium sandbox support. Keep sandbox restrictions enabled. Sign out before removing a client. Desktop profiles persist across upgrades and removal. Windows Setup leaves separately extracted portable copies in place.

### Linux troubleshooting

If the launcher is blank and the terminal reports EGL initialization failures in WSLg, try `gmn-panel --disable-gpu` for that launch. This leaves the browser sandbox enabled. Use a normal desktop user session. Where possible install the DEB or RPM through the distribution package manager so it resolves shared libraries.

## Connect to an existing panel

Open the HTML file, install the APK, or extract the entire desktop archive and run GMN Panel. On macOS the wrapper is unsigned and not notarized. On 32-bit systems use the HTML launcher in a compatible browser.

Enter the server origin, including the port. For example, use https://panel.example.org on a private HTTPS gateway. If local name resolution fails, use the host's LAN address instead. HTTP on a trusted LAN requires a second confirmation and sends the login in clear text. Do not expose an HTTP panel to the public internet.

Sign in on the panel. Available features depend on the host. A saved address is optional. Forgetting an address does not end a session. Sign out on shared devices. On desktop, use `Ctrl+L`/`Cmd+L` to switch hosts, `Ctrl+R`/`Cmd+R` or `F5` to reload (or retry the panel origin from an error page), `Ctrl+0`/`Cmd+0` (`=`/`-`) to adjust or reset zoom, or `Clear sessions` to erase local storage, HTTP cache, and auth cache. On Android use Back to return to the launcher. Published `v0.1.0` and `v0.1.1` release archives remain available.

## Panel security boundaries

The panel administrator must explicitly enable writes with `GMN_PANEL_CONTROLS=1`. When the host runs the latest pi-gmn-panel, its enhanced routes for Home Assistant and the authorized local audio library require more than a panel login. These routes work only when the panel is reached through Cloudflare Access (RS256) and the panel itself verifies its authenticated session cookie, a per-request CSRF token, and a same-origin check. API Bearer credentials are deliberately rejected on these sensitive routes, so a bearer header never unlocks Home Assistant or audio library controls. Read-only diagnostics on the panel also expose `/api/model-routes?lines=300|600|1000` (with `transport_error` counts), anonymous `autonomy` `detail_counts` reason tags, and CSRF-protected `POST /api/qq/watchdog/unlock` for clearing risk-control lockouts after manual verification.

The clients send the panel session cookie only to the exact origin that was entered. The web launcher rejects non-origin input (paths, queries, userinfo), non-loopback plain HTTP, and reserved lookalike hostnames ending in .test, .example, .invalid, or a .localhost subdomain. Enter the origin exactly as served by the protected gateway.

## Local build and verification

Use Python 3.11 or newer. Build artifacts are generated under `dist/` (ignored by Git):

```sh
# 1. Verify source security invariants and desktop script syntax
python3 -m unittest discover -s tests -q
node --check desktop/main.cjs
node --test tests/launcher.test.cjs

# 2. Copy the standalone browser client and pack desktop archives (requires a local download cache directory)
python3 tools/web.py
python3 tools/desktop.py /path/to/electron-cache

# 3. Build a signed Android APK (signing keystore must live outside this checkout)
GMN_SIGN_PASS="..." python3 tools/android.py /path/to/android-platform /path/to/build-tools /path/outside/repo/release.jks

# 4. Build Windows and Linux installers on Linux with NSIS, dpkg-deb and rpmbuild
python3 tools/windows.py
python3 tools/linux.py

# 5. On macOS with Xcode command line tools, or use the manual macOS workflow
bash packaging/macos.sh arm64
bash packaging/macos.sh x64

# 6. Bring the resulting files together in dist/ and generate SHA256SUMS.txt
python3 tests/verify.py --all
```

The full validation expects 19 files. Without `--all`, the verifier checks only the six ZIPs, the APK and standalone HTML. The manual macOS workflow validates each CPU, checks ad hoc code signing, lists the PKG payload, mounts each DMG and verifies its contents. Download the two job artifacts and verify their checksum files before combining them with local builds. No signing credentials or panel connection settings belong in this repository.

## Roadmap & architecture boundaries

- **M1 (Done in v0.1.0):** Cross-platform origin-pinned Web / Electron / Android launcher shells connecting to [Pi GMN Panel](https://github.com/frostmoon-rui/pi-gmn-panel).
- **M2. Owner controls & gateway:** Scoped device enrollment, revocation, idempotent mutations, and audit receipts.
- **M3. Native UX & signed releases:** Automated reproducible releases and optional tray/push integrations.
- **M4. Optional host management:** Keep process restarts and privileged host controls isolated behind explicit allowlists.

See [gateway boundaries](GATEWAY.md) and the [release signing & verification guide](SIGNING.md). The bot ([`gmn_bot`](https://github.com/frostmoon-rui/gmn_bot)), [autonomy engine](https://github.com/frostmoon-rui/gmn_bot_autonomy), [management panel](https://github.com/frostmoon-rui/pi-gmn-panel), and [Pi deployment hub](https://github.com/frostmoon-rui/raspberry-pi-linux) remain independent repositories.
