"""Check client archives before distribution and create a local checksum list."""
import hashlib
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
    assert b"com/frostmoonrui/gmnpanel/Main" in z.read("classes.dex")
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
with (out/"SHA256SUMS.txt").open("w", encoding="ascii", newline="\n") as fp:
    for path in files:
        with path.open("rb") as src:
            print(hashlib.file_digest(src, "sha256").hexdigest(), " *"+path.name, sep="", file=fp)
