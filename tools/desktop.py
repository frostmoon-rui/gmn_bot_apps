"""Pack stock verified Electron runtimes without rebuilding native dependencies."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import hashlib, sys, subprocess, shutil
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT/"dist"
CACHE = Path(sys.argv[1]).resolve()
OUT.mkdir(exist_ok=True)
CACHE.mkdir(exist_ok=True)
VERSION = "45.8.3"
def add(z,path,data,mode=0o100644):
    info=ZipInfo(path)
    info.create_system=3
    info.external_attr=mode<<16
    z.writestr(info,data,compress_type=ZIP_DEFLATED)
def build(f,digest):
    src=CACHE/f
    if not src.exists():
        subprocess.run(["curl","-fsSL","--retry","2","-o",str(src),"https://github.com/electron/electron/releases/download/v"+VERSION+"/"+f],check=True)
    with src.open("rb") as fp:
        if hashlib.file_digest(fp,"sha256").hexdigest()!=digest:
            raise ValueError(f)
    target=f.removeprefix("electron-v"+VERSION+"-").removesuffix(".zip")
    mac=target.startswith("darwin")
    folder="GMN Panel.app/Contents/" if mac else "GMN Panel/"
    base=folder+"Resources/" if mac else folder
    app=base+("client/" if mac else "resources/app/")
    dst=OUT/("GMN-Panel-"+target+".zip")
    with ZipFile(src) as source,ZipFile(dst.with_suffix(".tmp"),"w",ZIP_DEFLATED,compresslevel=1) as archive:
        for item in source.infolist():
            path=item.filename
            if not mac and path=="resources/default_app.asar":
                continue
            if path in ("electron","electron.exe"):
                path=path.replace("electron","GMN-Panel")
            if not mac and path in ("GMN-Panel","chrome-sandbox","chrome_crashpad_handler"):
                item.create_system=3
                item.external_attr=0o100755<<16
            with source.open(item) as srcf:
                item.filename=base+path
                with archive.open(item,"w") as out:
                    shutil.copyfileobj(srcf,out,1024*512)
        if mac:
            add(archive,folder+"Info.plist",b"""<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>GMN-Panel</string><key>CFBundleName</key><string>GMN Panel</string>
<key>CFBundleIdentifier</key><string>com.frostmoonrui.gmnpanel</string><key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>0.1.0</string></dict></plist>""")
            add(archive,folder+"MacOS/GMN-Panel",b"""#!/bin/sh
base="$(dirname "$0")/../Resources"
exec "$base/Electron.app/Contents/MacOS/Electron" "$base/client"
""",0o100755)
        for p in (ROOT/"desktop/main.cjs",ROOT/"desktop/package.json",ROOT/"web/index.html"):
            add(archive,app+p.name,p.read_bytes())
    dst.with_suffix(".tmp").replace(dst)
    print(dst.name,flush=True)
for line in sorted((ROOT/"tools/electron.sha256").read_text().splitlines(),reverse=True):
    checksum,name=line.split(" *")
    if len(sys.argv)==2 or any(name.endswith("-"+t+".zip") for t in sys.argv[2:]):
        build(name,checksum)
