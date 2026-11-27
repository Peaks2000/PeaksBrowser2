#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

import argparse
import os
from pathlib import Path
import platform
import shutil
import subprocess
import tempfile
import tomllib

PROJECT = Path(__file__).resolve().parent.parent
PACKAGING = PROJECT / "packaging"


def find_tool(name, fallback):
    path = shutil.which(name)
    if path:
        return Path(path)
    if fallback.is_file():
        return fallback
    raise FileNotFoundError(f"Install {name} or add it to PATH")


def main():
    parser = argparse.ArgumentParser(description="Compile the PeaksBrowser2 Windows x64 setup wizard")
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if platform.system() != "Windows" or platform.machine().lower() not in ("amd64", "x86_64"):
        parser.error("Use a native Windows x64 build host")

    program_files = Path(os.environ["ProgramFiles"])
    program_files_x86 = Path(os.environ.get("ProgramFiles(x86)", program_files))
    nsis = find_tool("makensis.exe", program_files_x86 / "NSIS/makensis.exe")
    candidates = [
        Path(os.environ.get("ProgramW6432", program_files)) / "7-Zip",
        program_files / "7-Zip",
        program_files_x86 / "7-Zip",
    ]
    if found := shutil.which("7z.exe"):
        candidates.append(Path(found).parent)
    extractor_dir = next((directory for directory in candidates
                          if all((directory / name).is_file()
                                 for name in ("7z.exe", "7z.dll", "License.txt"))), None)
    if extractor_dir is None:
        parser.error("Use the full 7-Zip installation with 7z.exe and 7z.dll")
    version = tomllib.loads((PROJECT / "Cargo.toml").read_text())["package"]["version"]
    output = args.output.resolve()
    output.mkdir(parents=True, exist_ok=True)
    setup = output / f"PeaksBrowser2-{version}-windows-x64-setup.exe"

    with tempfile.TemporaryDirectory(prefix="peaks-windows-packaging-") as directory:
        work = Path(directory)
        target = work / "cargo"
        subprocess.run(
            ["cargo", "build", "--locked", "--release", "--target", "x86_64-pc-windows-msvc",
             "--target-dir", target],
            cwd=PROJECT, check=True,
        )
        payload = work / "payload"
        payload.mkdir()
        native = target / "x86_64-pc-windows-msvc/release"
        shutil.copy2(native / "peaksbrowser2.exe", payload)
        runtime = payload / "runtime"
        runtime.mkdir()
        shutil.copy2(native / "peaks_gecko_bridge.dll", runtime)
        shutil.copytree(PROJECT / "app", payload / "app")
        for source in (PROJECT / "LICENSE", PACKAGING / "THIRD-PARTY-NOTICES.txt"):
            shutil.copy2(source, payload)
        shutil.copy2(extractor_dir / "License.txt", payload / "7-Zip-LICENSE.txt")
        subprocess.run([
            nsis, "/V2", f"/DAPP_VERSION={version}", f"/DSETUP_FILE={setup}",
            f"/DPAYLOAD_DIR={payload}", f"/DWINDOWS_SOURCE={PACKAGING / 'windows'}",
            f"/DEXTRACTOR_DIR={extractor_dir}", PACKAGING / "windows/setup.nsi",
        ], check=True)
    print(setup)


if __name__ == "__main__":
    main()
