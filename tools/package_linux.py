#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

import argparse
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile
import tomllib

PROJECT = Path(__file__).resolve().parent.parent
PACKAGING = PROJECT / "packaging"
DESKTOP = PACKAGING / "linux/peaksbrowser2.desktop"
DEBIAN_ARCHITECTURES = {"x86_64": "amd64", "aarch64": "arm64"}
DEBIAN_DEPENDENCIES = (
    "libc6 (>= 2.34), libgcc-s1, libstdc++6, libgtk-3-0t64 | libgtk-3-0, "
    "libasound2t64 | libasound2, libdbus-1-3, libx11-6, libxcomposite1, "
    "libxdamage1, libxext6, libxfixes3, libxrandr2, libxrender1, "
    "libxcb1, libdrm2, libgbm1, libfontconfig1, libfreetype6, xdg-utils"
)


def build_deb(payload, work, output, version, architecture):
    root = work / "deb"
    install = root / "usr/lib/peaksbrowser2"
    shutil.copytree(payload, install, symlinks=True)

    for folder in ("DEBIAN", "usr/bin", "usr/share/applications", "usr/share/doc/peaksbrowser2"):
        (root / folder).mkdir(parents=True)
    (root / "usr/bin/peaksbrowser2").symlink_to("../lib/peaksbrowser2/peaksbrowser2")
    shutil.copy2(DESKTOP, root / "usr/share/applications")
    copyright_file = root / "usr/share/doc/peaksbrowser2/copyright"
    copyright_file.write_text(
        (payload / "THIRD-PARTY-NOTICES.txt").read_text(encoding="utf-8") + "\n" +
        (payload / "LICENSE").read_text(encoding="utf-8"),
        encoding="utf-8",
    )
    size = (sum(path.stat().st_size for path in install.rglob("*") if path.is_file()) + 1023) // 1024
    (root / "DEBIAN/control").write_text(
        f"Package: peaksbrowser2\nVersion: {version}\nSection: web\nPriority: optional\n"
        f"Architecture: {architecture}\nMaintainer: Peaks2000\nInstalled-Size: {size}\n"
        f"Depends: {DEBIAN_DEPENDENCIES}\nHomepage: https://github.com/Peaks2000/PeaksBrowser2\n"
        "Description: Standalone Gecko web browser\n"
        " PeaksBrowser2 includes a Rust launcher and a dedicated Gecko application shell.\n",
        encoding="utf-8",
    )
    result = output / f"peaksbrowser2_{version}_{architecture}.deb"
    subprocess.run(["dpkg-deb", "--root-owner-group", "-Zxz", "--build", root, result], check=True)
    return result


def build_rpm(payload, work, output, version, architecture):
    subprocess.run([
        "rpmbuild", "-bb", "--target", architecture,
        "--define", f"_topdir {work / 'rpm'}",
        "--define", f"package_payload {payload}",
        "--define", f"package_version {version}",
        "--define", f"desktop_entry {DESKTOP}",
        PACKAGING / "linux/peaksbrowser2.spec",
    ], check=True)
    name = f"peaksbrowser2-{version}-1.{architecture}.rpm"
    result = output / name
    shutil.copy2(work / "rpm/RPMS" / architecture / name, result)
    return result


def main():
    parser = argparse.ArgumentParser(description="Package a Linux PeaksBrowser2 build as RPM and DEB")
    parser.add_argument("package", type=Path, help="Output from tools/build.py")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    package = args.package.resolve()
    required = ("peaksbrowser2", "app/application.ini", "runtime/gecko-runtime",
                "runtime/libpeaks_gecko_bridge.so", "runtime/omni.ja", "LICENSE")
    if not all((package / name).is_file() for name in required):
        parser.error("Expected a built Linux PeaksBrowser2 directory")
    architecture = platform.machine()
    if platform.system() != "Linux" or architecture not in DEBIAN_ARCHITECTURES:
        parser.error("Use a native Linux packaging host matching the build architecture")

    version = tomllib.loads((PROJECT / "Cargo.toml").read_text())["package"]["version"]
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="peaks-linux-packaging-") as directory:
        work = Path(directory)
        payload = work / "payload"
        shutil.copytree(package, payload, symlinks=True)
        shutil.copy2(PACKAGING / "THIRD-PARTY-NOTICES.txt", payload)
        files = (
            build_deb(payload, work, work, version, DEBIAN_ARCHITECTURES[architecture]),
            build_rpm(payload, work, work, version, architecture),
        )
        for file in files:
            shutil.move(file, output / file.name)
            print(output / file.name)


if __name__ == "__main__":
    main()
