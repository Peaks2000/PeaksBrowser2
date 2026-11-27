# Build PeaksBrowser2

Install Rust, Python 3.12 or newer, and the Linux desktop libraries required by Mozilla Gecko. The development package supports Linux x86_64 and aarch64.

```sh
python3 tools/build.py
build/PeaksBrowser2/peaksbrowser2
```

Pass `--archive /path/to/firefox-153.8.0esr.tar.xz` to use a local Mozilla release archive. The build verifies the archive against the pinned SHA-512 checksum. The output directory must be new.

The Rust launcher accepts an optional HTTP or HTTPS URL and `--profile=NAME`. It stores profiles under the platform's user data directory.

## Architecture

The app has its own Gecko application manifest, application ID, preferences, chrome, and profile tree. The Linux package uses Gecko's native application bootstrap and platform runtime binaries from Mozilla ESR. It ships the shared toolkit archive and excludes the Firefox desktop application archive. Gecko opens the PeaksBrowser2 interface directly and creates out-of-process browsing contexts for web pages.

The build also compiles the native Rust Gecko connector. It owns the address rules, command dispatch between web and internal views, progress decisions, and connection labels. The privileged chrome adapter forwards Gecko's DOM calls and notifications across a versioned native ABI. The launcher and the connector are built together on each platform.

The current runtime package uses Mozilla's desktop build as the source of Gecko binaries. Startup can emit diagnostics about Firefox-specific components compiled into that runtime whose application resources are absent. A dedicated engine build and a macOS package are future work.

Gecko receives the application's HTTPS-only, local network, tracking protection, and Safe Browsing defaults. Automatic private-network exceptions use Gecko's IP-literal handling. Local DNS names such as `.local` continue to require HTTPS until an exemption can bind the DNS result to the connection. Completed downloads go through an approval prompt before a manual external opening. The Gecko download launch service rejects automatic launches. PDF rendering and site-triggered external protocols are disabled. The native PDF permission flow and Firefox WebExtension integration are unfinished.

To take a Gecko security update, update the version and checksums in `tools/build.py` and `packaging/windows/prepare-runtime.ps1` and the minimum and maximum Gecko versions in `app/application.ini`, then rebuild and rerun the tests. Each installed runtime is replaced by a freshly built package.

## Release packages

Build the native Linux bundle first, then create RPM and DEB files using `rpmbuild` and `dpkg-deb`.

```sh
python3 tools/build.py
python3 tools/package_linux.py build/PeaksBrowser2 --output build/installers
```

On Windows x64, install Rust with the `x86_64-pc-windows-msvc` target, Python, NSIS, and full 7-Zip. Run `python tools/package_windows.py --output build/installers`. The setup wizard installs for the current user and downloads the pinned runtime from Mozilla over HTTPS. It checks the SHA-512 hash before extracting the engine for PeaksBrowser2. Uninstall preserves browser profiles.

The setup wizard uses 7-Zip for archive extraction. Its source is available from [7-Zip downloads](https://www.7-zip.org/download.html). The installed third-party notices link to the exact upstream engine source.

## Test

```sh
cargo test --locked
python3 tests/smoke.py build/PeaksBrowser2
```

The smoke test uses OpenSSL to create an untrusted loopback TLS certificate. It checks application identity, Gecko content isolation, settings and cookies, download cancellation, manual file-launch approval, HTTPS upgrades, and certificate rejection against local fixtures.
