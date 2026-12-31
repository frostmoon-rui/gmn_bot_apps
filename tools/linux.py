"""Build DEB and RPM packages on Linux without root or target emulation."""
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
SUMMARY = "Desktop client for the GMN Bot management panel"
DEPENDENCIES = ("libgtk-3-0 | libgtk-3-0t64, libnss3, libxss1, libxtst6, libatspi2.0-0 | libatspi2.0-0t64, "
                "libasound2 | libasound2t64, libgbm1, libx11-xcb1, libdrm2, libxkbcommon0, "
                "libcups2 | libcups2t64, libnotify4, libsecret-1-0, libxrandr2, libxfixes3, libxdamage1")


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


def stage(work, arch):
    if arch not in {"x64", "arm64"}:
        raise ValueError("Unsupported Linux arch: " + str(arch))
    base = work / "payload"
    app = base / "opt/gmn-panel"
    app.parent.mkdir(parents=True)
    with ZipFile(OUT / f"GMN-Panel-linux-{arch}.zip") as z:
        _safe_extract(z, work)
        (work / "GMN Panel").rename(app)
        for item in z.infolist():
            if item.external_attr >> 16 & 0o111:
                (app / item.filename.removeprefix("GMN Panel/")).chmod(0o755)
    for src in ("desktop/main.cjs", "desktop/package.json", "web/index.html"):
        if (app/"resources/app"/Path(src).name).read_bytes() != (ROOT/src).read_bytes():
            raise ValueError("Stale archive: " + src)
    for name in ("GMN-Panel", "chrome_crashpad_handler", "chrome-sandbox"):
        (app / name).chmod(0o755)
    icon = base / "usr/share/icons/hicolor/1024x1024/apps/gmn-panel.png"
    entry = base / "usr/share/applications/gmn-panel.desktop"
    link = base / "usr/bin/gmn-panel"
    for file in (icon, entry, link):
        file.parent.mkdir(parents=True, exist_ok=True)
    link.symlink_to("/opt/gmn-panel/GMN-Panel")
    shutil.copyfile(ROOT / "packaging/panel.png", icon)
    entry.write_text(f"""[Desktop Entry]
Type=Application
Name=GMN Panel
Comment={SUMMARY}
TryExec=/opt/gmn-panel/GMN-Panel
Exec=/opt/gmn-panel/GMN-Panel
Icon=gmn-panel
Terminal=false
Categories=Network;Utility;
StartupNotify=true
""")
    return base


def rpm(work, base, cpu):
    if cpu not in {"x86_64", "aarch64"} or re.search(r'[%"{}\r\n]', f"{work}{base}"):
        raise ValueError("Invalid RPM target or macro-unsafe build path")
    spec = work / "gmn-panel.spec"
    spec.write_text(f"""%global __os_install_post %{{nil}}
%global _build_id_links none
Name: gmn-panel
Version: {VERSION}
Release: 1
Summary: {SUMMARY}
License: LicenseRef-GMN-Panel AND MIT
AutoReqProv: no
Requires: gtk3, nss, alsa-lib, mesa-libgbm, libX11, libXcomposite, libXdamage, libXrandr, libXfixes
Requires: libX11-xcb.so.1()(64bit)
Requires: cups-libs, libdrm, libxkbcommon, libnotify, libsecret, libXScrnSaver, libXtst, at-spi2-core
%description
{SUMMARY}. Sign in with your own GMN Panel server.

%install
mkdir -p "%{{buildroot}}"
cp -a "{base}/." "%{{buildroot}}/"

%files
/opt/gmn-panel
/usr/bin/gmn-panel
/usr/share/applications/gmn-panel.desktop
/usr/share/icons/hicolor/1024x1024/apps/gmn-panel.png
""")
    subprocess.run(["rpmbuild", "--quiet", "-bb", "--target", cpu, "--define", f"_topdir {work}",
                    "--define", "_binary_payload w3.gzdio", spec], check=True)
    package, = (work/"RPMS").rglob("*.rpm")
    subprocess.run(["rpmkeys", "--checksig", package], check=True)
    assert subprocess.check_output(["rpm", "-qp", "--qf", "%{ARCH}", package], text=True) == cpu
    shutil.copyfile(package, OUT/package.name)


def deb(work, base, cpu):
    if cpu not in {"amd64", "arm64"}:
        raise ValueError("Unsupported DEB arch: " + str(cpu))
    info = base / "DEBIAN"
    info.mkdir(mode=0o755)
    size = sum(x.stat().st_size for x in base.rglob("*") if not x.is_symlink() and x.is_file())
    (info/"control").write_text(f"""Package: gmn-panel
Version: {VERSION}
Architecture: {cpu}
Section: net
Priority: optional
Installed-Size: {(size + 1023) // 1024}
Maintainer: frostmoon-rui <frostmoon-rui@users.noreply.github.com>
Homepage: https://github.com/frostmoon-rui/gmn_bot_apps
Depends: {DEPENDENCIES}
Description: {SUMMARY}
 Connect to your GMN Panel server from the application menu.
""")
    dest = work / f"gmn-panel_{VERSION}_{cpu}.deb"
    subprocess.run(["dpkg-deb", "--root-owner-group", "-Zgzip", "-z3", "-b", base, dest], check=True)
    assert subprocess.check_output(["dpkg-deb", "-f", dest, "Architecture"], text=True).strip() == cpu
    shutil.copyfile(dest, OUT/dest.name)


if __name__ == "__main__":
    for arch, deb_cpu, rpm_cpu in (("x64", "amd64", "x86_64"), ("arm64", "arm64", "aarch64")):
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            base = stage(work, arch)
            rpm(work, base, rpm_cpu)
            deb(work, base, deb_cpu)
