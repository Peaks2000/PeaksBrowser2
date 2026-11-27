# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

# Gecko is supplied as a published runtime. Preserve every executable byte.
%global debug_package %{nil}
%global __os_install_post %{nil}
%global _binary_filedigest_algorithm 8

Name:           peaksbrowser2
Version:        %{package_version}
Release:        1
Summary:        Standalone Gecko web browser
License:        MPL-2.0 AND LGPL-2.1-or-later AND MIT AND BSD-3-Clause AND Apache-2.0
URL:            https://github.com/Peaks2000/PeaksBrowser2
AutoReqProv:     no
Requires:        glibc >= 2.34, libgcc, libstdc++, gtk3, alsa-lib, dbus-libs
Requires:        libX11, libXcomposite, libXdamage, libXext, libXfixes, libXrandr, libXrender
Requires:        libxcb, libdrm, mesa-libgbm, fontconfig, freetype, xdg-utils

%description
PeaksBrowser2 is a desktop browser with a Rust launcher and a dedicated Gecko application shell.

%install
install -d "%{buildroot}%{_libdir}/peaksbrowser2" "%{buildroot}%{_bindir}" "%{buildroot}%{_datadir}/applications"
cp -a "%{package_payload}/." "%{buildroot}%{_libdir}/peaksbrowser2/"
ln -s "../%{_lib}/peaksbrowser2/peaksbrowser2" "%{buildroot}%{_bindir}/peaksbrowser2"
install -m 0644 "%{desktop_entry}" "%{buildroot}%{_datadir}/applications/peaksbrowser2.desktop"

%files
%{_bindir}/peaksbrowser2
%{_libdir}/peaksbrowser2
%{_datadir}/applications/peaksbrowser2.desktop
