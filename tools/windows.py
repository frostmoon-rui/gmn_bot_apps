"""Create per-user Windows setup executables from verified GMN desktop archives."""
import json
import re
import shutil
import stat
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "dist"
VERSION = json.loads((ROOT / "desktop/package.json").read_text())["version"]
if not re.fullmatch(r"\d+\.\d+\.\d+", VERSION):
    raise ValueError("Invalid release version: " + str(VERSION))


def _safe_extract(zf: ZipFile, dest: Path) -> None:
    root = dest.resolve()
    for member in zf.infolist():
        name = member.filename
        if not name or name.startswith(("/", "\\")) or "\\" in name or ":" in name:
            raise ValueError("Unsafe archive path: " + name)
        if stat.S_ISLNK(member.external_attr >> 16):
            raise ValueError("Symlink entry refused: " + name)
        target = (root / name).resolve()
        if target != root and root not in target.parents:
            raise ValueError("Zip-Slip path refused: " + name)
    zf.extractall(root)


def build(arch):
    if arch not in {"x64", "arm64"}:
        raise ValueError("Unsupported Windows arch: " + str(arch))
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        with ZipFile(OUT / f"GMN-Panel-win32-{arch}.zip") as z:
            _safe_extract(z, work)
        base = work / "payload"
        (work / "GMN Panel").rename(base)
        for src in ("desktop/main.cjs", "desktop/package.json", "web/index.html"):
            if (base/"resources/app"/Path(src).name).read_bytes() != (ROOT/src).read_bytes():
                raise ValueError("Stale archive: " + src)
        for name in ("panel.ico", "windows.nsi"):
            shutil.copy(ROOT / "packaging" / name, work)
        shutil.copy(work / "panel.ico", base)
        with (work / "remove.nsh").open("w", encoding="utf-8") as file:
            for p in sorted(base.rglob("*"), reverse=True):
                item = p.relative_to(base).as_posix().replace("/", "\\")
                if any(c in item for c in '$"\r\n'):
                    raise ValueError(item)
                verb = "RMDir" if p.is_dir() else "Delete"
                print(f'{verb} "$INSTDIR\\{item}"', file=file)
        subprocess.run(["makensis", "-V2", "-DARCH=" + arch, "-DVERSION=" + VERSION,
                        "windows.nsi"], cwd=work, check=True)
        dst = OUT / f"GMN-Panel-{VERSION}-Windows-{arch}-Setup.exe"
        shutil.copyfile(work/dst.name, dst)
        print(dst.name, flush=True)


if __name__ == "__main__":
    for target in ("x64", "arm64"):
        build(target)
