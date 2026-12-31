#!/bin/bash
# Native macOS build. Accept one archive assembled by tools/desktop.py.
set -euo pipefail
cd "$(dirname "$0")/.."
case "$1" in
  arm64) cpu=arm64 ;;
  x64) cpu=x86_64 ;;
  *) exit 2 ;;
esac
version=$(python3 -c 'import json; print(json.load(open("desktop/package.json"))["version"])')
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 2
temp=$(mktemp -d)
mount="$temp/verify"
cleanup(){
  if mount | grep -Fq " on $mount ("; then hdiutil detach "$mount"; fi
  rm -rf -- "$temp"
}
trap cleanup EXIT
mkdir -p "$temp/image" "$mount" "$temp/panel.iconset"
ditto -x -k "dist/GMN-Panel-darwin-$1.zip" "$temp/image"
app="$temp/image/GMN Panel.app"
contents="$app/Contents"
inner="$contents/Resources/Electron.app/Contents/MacOS/Electron"
lipo "$inner" -verify_arch "$cpu"
for size in 16 32 128 256 512; do
  sips -z "$size" "$size" packaging/panel.png --out "$temp/panel.iconset/icon_${size}x${size}.png" >/dev/null
  sips -z "$((size*2))" "$((size*2))" packaging/panel.png --out "$temp/panel.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$temp/panel.iconset" -o "$contents/Resources/panel.icns"
plutil -insert CFBundleIconFile -string panel.icns "$contents/Info.plist"
plutil -insert CFBundleVersion -string "$version" "$contents/Info.plist"
plutil -replace CFBundleShortVersionString -string "$version" "$contents/Info.plist"
plutil -lint "$contents/Info.plist"
clang -Wall -Werror -arch "$cpu" -mmacosx-version-min=12.0 packaging/launcher.c -o "$contents/MacOS/GMN-Panel"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --strict "$app"
out="$PWD/dist/GMN-Panel-$version-macOS-$1"
pkgbuild --component "$app" --install-location /Applications --identifier com.frostmoonrui.gmnpanel --version "$version" "$out.pkg"
pkgutil --payload-files "$out.pkg" > "$temp/payload"
grep -F 'Contents/Resources/client/main.cjs' "$temp/payload"
ln -s /Applications "$temp/image/Applications"
hdiutil create -quiet -volname "GMN Panel" -fs HFS+ -srcfolder "$temp/image" -format UDZO -ov "$out.dmg"
hdiutil verify "$out.dmg"
hdiutil attach -readonly -nobrowse -mountpoint "$mount" "$out.dmg"
codesign --verify --strict "$mount/GMN Panel.app"
cmp "$mount/GMN Panel.app/Contents/Resources/client/index.html" web/index.html
hdiutil detach "$mount"
(cd dist && shasum -a 256 "GMN-Panel-$version-macOS-$1.dmg" "GMN-Panel-$version-macOS-$1.pkg" > "macOS-$1.sha256")
