# Release Signing, Notarization, and Verification Guide (v0.1.1+)

This document defines the release signing and verification checklist for future `v0.1.1+` builds of **GMN Bot Apps**. `v0.1.0` shipped unsigned desktop builds and a locally signed Android APK; never commit certificates, keystores, notarization profiles, GPG private keys, or passphrases into this repository.

## General key-handling rules

- Keep all signing keys, keystores, `.p12`/`.pfx` files, and API keys outside the Git checkout (for example, in a dedicated offline HSM, OS keychain, or ephemeral CI secret store).
- Pin upstream Electron downloads against [`tools/electron.sha256`](tools/electron.sha256) before packaging.
- Sign final release binaries **before** generating `SHA256SUMS.txt` so published hashes cover the signed artifacts.

## 1. Windows (Authenticode)

Applies to `GMN-Panel-Setup-win32-x64.exe`, `GMN-Panel-Setup-win32-arm64.exe`, and the inner desktop launcher executables inside the Windows portable archives.

1. Use an OV/EV code-signing certificate backed by a hardware token or cloud KMS.
2. Sign both inner executables (prior to NSIS packaging) and the final NSIS Setup installers with SHA-256 and an RFC 3161 timestamp server:
   ```powershell
   signtool.exe sign /fd sha256 /tr http://timestamp.digicert.com /td sha256 /a "<artifact.exe>"
   ```
3. Verify each signed binary on a clean Windows host:
   ```powershell
   signtool.exe verify /pa /v "<artifact.exe>"
   ```

## 2. macOS (Developer ID + Notarization)

Applies to `arm64` and `x64` `.app` bundles, `.dmg` disk images, and `.pkg` installers built with `packaging/macos.sh`.

1. Import **Developer ID Application** and **Developer ID Installer** identities into an ephemeral macOS keychain (never committed to Git).
2. Sign nested frameworks/helpers inside out, then sign `GMN Panel.app` with Hardened Runtime and a secure timestamp:
   ```sh
   codesign --force --options runtime --timestamp --sign "Developer ID Application: <TEAM>" "GMN Panel.app"
   ```
3. Sign `.pkg` installers with `productsign --sign "Developer ID Installer: <TEAM>"` and wrap the signed `.app` into the `.dmg` (and sign the `.dmg` with `Developer ID Application`).
4. Submit both `.dmg` and `.pkg` artifacts to Apple notarization via `notarytool` using an App Store Connect API key profile stored outside the repo, then staple the tickets:
   ```sh
   xcrun notarytool submit "<artifact>" --keychain-profile "<profile>" --wait
   xcrun stapler staple "<artifact>"
   ```
5. Verify signature integrity and Gatekeeper acceptance before upload:
   ```sh
   codesign --verify --deep --strict --verbose=2 "GMN Panel.app"
   spctl --assess --type execute --verbose=2 "GMN Panel.app"
   spctl --assess --type install --verbose=2 "<artifact.pkg>"
   ```

## 3. Android (Release Keystore)

Applies to `GMN-Panel.apk` produced by `tools/android.py`.

1. Maintain a single long-lived release keystore outside the checkout (for example, `/path/outside/repo/release.jks`, mode `0600`) backed up in encrypted offline storage. Changing the signing key breaks in-place Android upgrades.
2. Supply the keystore password via `GMN_SIGN_PASS` at build time rather than on the command line or in tracked files:
   ```sh
   GMN_SIGN_PASS="<passphrase>" python3 tools/android.py /path/to/android-platform /path/to/build-tools /path/outside/repo/release.jks
   ```
3. Confirm APK Signature Scheme v2/v3 validity and inspect the certificate digest:
   ```sh
   apksigner verify --verbose --print-certs dist/GMN-Panel.apk
   ```

## 4. Linux (GPG / SHA-256 & RPM Dependency Verification)

Applies to `.deb` (`amd64`, `arm64`), `.rpm` (`x86_64`, `aarch64`), portable `.zip` archives, and the combined `SHA256SUMS.txt` manifest.

1. Verify every `.rpm` declares the required X11/XCB runtime bridge (`libX11-xcb.so.1()(64bit)`) and passes package integrity checks:
   ```sh
   rpm -qpR dist/gmn-panel-*.x86_64.rpm | grep -F 'libX11-xcb.so.1()(64bit)'
   rpm -qpR dist/gmn-panel-*.aarch64.rpm | grep -F 'libX11-xcb.so.1()(64bit)'
   rpmkeys --checksig dist/gmn-panel-*.rpm
   ```
2. Spot-check Debian package metadata (`dpkg-deb --info dist/gmn-panel-*.deb`).
3. Run the full release verifier to confirm all 19 build assets and produce `dist/SHA256SUMS.txt`:
   ```sh
   python3 tests/verify.py --all
   (cd dist && sha256sum -c SHA256SUMS.txt)
   ```
4. Optionally sign the final manifest with an offline release GPG key and publish the detached ASCII-armored signature alongside `SHA256SUMS.txt`:
   ```sh
   gpg --armor --detach-sign --output dist/SHA256SUMS.txt.asc dist/SHA256SUMS.txt
   gpg --verify dist/SHA256SUMS.txt.asc dist/SHA256SUMS.txt
   ```
