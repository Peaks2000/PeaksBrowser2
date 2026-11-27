#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

import argparse
import hashlib
from pathlib import Path
import platform
import shutil
import subprocess
import tarfile
import tempfile
from urllib.request import urlopen

PROJECT = Path(__file__).resolve().parent.parent
ESR = "153.8.0esr"
CHECKSUMS = {
    "x86_64": "35e7b54b58aca4516e0d7992ddfdc30102c236dedc269e1f53a1581b1ca7cb55b9f946c57acf98eff3a4add594af08cfe083d33665aa0a2ab230bd2f0c38b4e1",
    "aarch64": "4f6c162b623a9b975ec58345c9224490bac5174d8305cb1710d046a969cd3c3e8b20eb3b6e2d72a07109cb4cf19e838445c0aed62f296dcee8c7622aee20f9a6",
}


def unpack_engine(archive, temporary, architecture):
    if archive is None:
        archive = temporary / "upstream.tar.xz"
        url = (f"https://archive.mozilla.org/pub/firefox/releases/{ESR}/"
               f"linux-{architecture}/en-US/firefox-{ESR}.tar.xz")
        with urlopen(url, timeout=45) as source, archive.open("wb") as destination:
            shutil.copyfileobj(source, destination)
    with archive.open("rb") as source:
        if hashlib.file_digest(source, "sha512").hexdigest() != CHECKSUMS[architecture]:
            raise ValueError("The archive does not match the pinned Gecko release checksum")
    with tarfile.open(archive) as source:
        source.extractall(temporary, filter="data")
    return temporary / "firefox"


def compile_native(temporary):
    target = temporary / "target"
    subprocess.run(
        ["cargo", "build", "--locked", "--release", "--target-dir", str(target)],
        cwd=PROJECT, check=True,
    )
    return target / "release"


def build(destination, archive):
    architecture = platform.machine()
    if platform.system() != "Linux" or architecture not in CHECKSUMS:
        raise ValueError("The packaged Gecko runtime currently targets Linux x86_64 and aarch64")

    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".peaks-build-", dir=destination.parent) as directory:
        temporary = Path(directory)
        unpacked = unpack_engine(archive, temporary, architecture)
        native = compile_native(temporary)
        package = temporary / "package"
        package.mkdir()
        runtime = package / "runtime"
        runtime.mkdir()
        shutil.copytree(PROJECT / "app", package / "app")
        shutil.copy2(PROJECT / "LICENSE", package / "LICENSE")
        shutil.copy2(native / "peaksbrowser2", package / "peaksbrowser2")
        shutil.copy2(native / "libpeaks_gecko_bridge.so", runtime)

        # Keep Gecko's platform binaries, security modules and toolkit archive.
        # The independent app supplies its own chrome and application manifest.
        for item in unpacked.iterdir():
            if item.name in {"browser", "firefox", "firefox.sig", "application.ini",
                              "distribution", "icons", "updater", "updater.ini", "removed-files",
                              "update-settings.ini", "default-browser-agent"}:
                continue
            native_names = {"firefox-bin": "gecko-runtime", "firefox-bin.sig": "gecko-runtime.sig"}
            target = runtime / native_names.get(item.name, item.name)
            if item.is_dir():
                shutil.copytree(item, target, symlinks=True)
            else:
                shutil.copy2(item, target, follow_symlinks=False)
        package.rename(destination)
    print(destination)


def main():
    parser = argparse.ArgumentParser(description="Package PeaksBrowser2 with the pinned Gecko ESR runtime")
    parser.add_argument("--archive", type=Path, help="Use a verified local archive instead of downloading it")
    parser.add_argument("--output", type=Path, default=PROJECT / "build/PeaksBrowser2")
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists():
        parser.error(f"Output already exists: {output}")
    build(output, args.archive)


if __name__ == "__main__":
    main()
