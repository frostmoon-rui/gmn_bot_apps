"""Check client archives before distribution and create a local checksum list."""
import hashlib
import json
import sys
from pathlib import Path
from zipfile import ZipFile

root = Path(__file__).resolve().parents[1]
out = root / "dist"
html = (root / "web/index.html").read_bytes()
assert (out / "GMN-Panel.html").read_bytes() == html
files = [out / "GMN-Panel.html", out / "GMN-Panel.apk"]
with ZipFile(files[1]) as z:
    assert z.testzip() is None
    assert z.read("assets/index.html") == html
    dex = z.read("classes.dex")
    assert b"com/frostmoonrui/gmnpanel/Main" in dex
    assert b"com/frostmoonrui/gmnpanel/PanelOrigin" in dex
for system in ("linux", "win32", "darwin"):
    for arch in ("x64", "arm64"):
        path = out / f"GMN-Panel-{system}-{arch}.zip"
        files.append(path)
        with ZipFile(path) as z:
            assert z.testzip() is None
            mac = system == "darwin"
            folder = "GMN Panel.app/Contents/" if mac else "GMN Panel/"
            app = folder + ("Resources/client/" if mac else "resources/app/")
            exe = folder + {"linux":"GMN-Panel","darwin":"MacOS/GMN-Panel","win32":"GMN-Panel.exe"}[system]
            assert z.getinfo(exe).file_size
            if system != "win32":
                assert (z.getinfo(exe).external_attr >> 16) & 0o111
            if mac:
                assert z.getinfo(folder+"Resources/Electron.app/Contents/MacOS/Electron").file_size
            for file in ("desktop/main.cjs","desktop/package.json","web/index.html"):
                assert z.read(app+Path(file).name) == (root/file).read_bytes()
        print(path.name, "OK", flush=True)
if "--all" in sys.argv:
    version = json.loads((root/"desktop/package.json").read_text())["version"]
    with ZipFile(out/"GMN-Panel-Web.zip") as z:
        assert z.testzip() is None
        assert set(z.namelist()) == {"index.html", "manifest.webmanifest", "register.js", "sw.js", "panel.png"}
        assert json.loads(z.read("manifest.webmanifest"))["display"] == "standalone"
        assert b"request.method" in z.read("sw.js")
        assert b"panelOrigin" in z.read("index.html")
        assert z.read("panel.png") == (root/"packaging/panel.png").read_bytes()
    files.append(out/"GMN-Panel-Web.zip")
    for arch, deb, rpm in [("x64", "amd64", "x86_64"), ("arm64", "arm64", "aarch64")]:
        mac = f"GMN-Panel-{version}-macOS-{arch}"
        for name, marker, offset in [
            (f"GMN-Panel-{version}-Windows-{arch}-Setup.exe", b"MZ", 0),
            (f"gmn-panel_{version}_{deb}.deb", b"!<arch>\n", 0),
            (f"gmn-panel-{version}-1.{rpm}.rpm", bytes.fromhex("edabeedb"), 0),
            (mac + ".pkg", b"xar!", 0), (mac + ".dmg", b"koly", -512),
        ]:
            path = out / name
            assert path.stat().st_size > 50_000_000, name
            with path.open("rb") as fp:
                fp.seek(offset, 2 if offset else 0)
                assert fp.read(len(marker)) == marker, name
            files.append(path)
            print(name, "OK", flush=True)
    assert len(set(files)) == 19

with (out/"SHA256SUMS.txt").open("w", encoding="ascii", newline="\n") as fp:
    for path in files:
        with path.open("rb") as src:
            print(hashlib.file_digest(src, "sha256").hexdigest(), " *"+path.name, sep="", file=fp)
