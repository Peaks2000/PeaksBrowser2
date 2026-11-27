#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import shutil
import sqlite3
import ssl
import subprocess
import tempfile
from threading import Thread
import time


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.server.requests.append(self.path)
        if self.path == "/download":
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Disposition", 'attachment; filename="fixture.bin"')
            self.send_header("Content-Length", str(256 * 65536))
            self.end_headers()
            try:
                for _ in range(256):
                    self.wfile.write(b"\x00" * 65536)
                    time.sleep(.02)
            except (BrokenPipeError, ConnectionResetError):
                pass
            return
        if self.path == "/completed-download":
            body = b"#!/bin/sh\nexit 0\n"
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Disposition", 'attachment; filename="fixture.sh"')
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path == "/redirect-public":
            self.send_response(302)
            self.send_header("Location", f"http://no-exemption.test:{self.server.server_port}/public-redirect")
            self.end_headers()
            return
        body = b"<!doctype html><title>Standalone Gecko fixture</title><p>Loopback test fixture</p>"
        self.send_response(200)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Content-Type", "text/html")
        if self.path == "/start":
            self.send_header("Set-Cookie", "peaks-smoke=retained; Max-Age=3600; SameSite=Lax")
        self.end_headers()
        self.wfile.write(body)


def check(package, temporary, server, tls_server):
    assert not (package / "runtime/browser/omni.ja").exists(), "Firefox application archive was bundled"
    candidate = temporary / "browser"
    candidate.mkdir()
    shutil.copy2(package / "peaksbrowser2", candidate / "peaksbrowser2")
    shutil.copytree(package / "app", candidate / "app")
    (candidate / "runtime").symlink_to(package / "runtime", target_is_directory=True)
    chrome = candidate / "app/chrome"
    shutil.copy2(Path(__file__).with_name("smoke-window.js"), chrome)
    shell = chrome / "shell.xhtml"
    shell.write_text(shell.read_text().replace(
        '  <script src="chrome://peaks/content/shell.js"/>',
        '  <script src="chrome://peaks/content/shell.js"/>\n'
        '  <script src="chrome://peaks/content/smoke-window.js"/>',
    ))

    data = temporary / "data"
    profile = data / "PeaksBrowser2/profiles/profile-smoke"
    profile.mkdir(parents=True)
    base = f"http://127.0.0.1:{server.server_port}"
    downloads = temporary / "downloads"
    downloads.mkdir()
    prefs = {
        "browser.dom.window.dump.enabled": True,
        "browser.download.dir": str(downloads),
        "browser.download.folderList": 2,
        "browser.download.useDownloadDir": True,
        "network.proxy.type": 0,
        "network.dns.localDomains": "no-exemption.test",
        "peaks.test.url": base,
        "peaks.test.tls": f"https://127.0.0.1:{tls_server.server_port}/invalid-certificate",
    }
    (profile / "user.js").write_text("".join(
        f"user_pref({json.dumps(name)}, {json.dumps(value)});\n" for name, value in prefs.items()
    ))
    command = [str(candidate / "peaksbrowser2"), "--profile=smoke", base + "/start"]
    environment = {**os.environ, "XDG_DATA_HOME": str(data), "MOZ_HEADLESS": "1"}
    output = temporary / "browser.log"
    start = time.monotonic()
    with output.open("w") as log:
        process = subprocess.Popen(command, env=environment, stdout=log, stderr=subprocess.STDOUT)
        try:
            while time.monotonic() - start < 35:
                contents = output.read_text(errors="replace")
                if "PEAKS_SMOKE_PASS" in contents:
                    break
                if "PEAKS_SMOKE_FAIL" in contents or process.poll() is not None:
                    raise AssertionError(contents)
                time.sleep(0.08)
            else:
                raise AssertionError("Timed out:\n" + contents)
        finally:
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=12)
    assert {"/start", "/new", "/download"} <= set(server.requests), server.requests
    assert not any(path.startswith("/public") for path in server.requests), server.requests
    stored = (profile / "prefs.js").read_text()
    assert 'user_pref("peaks.appearance", "dark");' in stored
    assert 'user_pref("peaks.newTabURL", ' + json.dumps(base + "/new") + ');' in stored
    assert not tls_server.requests, "The browser accepted an untrusted TLS certificate"
    with sqlite3.connect(profile / "cookies.sqlite") as cookies:
        assert cookies.execute("SELECT value FROM moz_cookies WHERE name = ?", ("peaks-smoke",)).fetchone() == ("retained",)
    print(f"Standalone Gecko, tabs, settings, downloads, file approval, HTTPS upgrades and TLS rejection passed in {time.monotonic() - start:.2f} s")


def main():
    parser = argparse.ArgumentParser(description="Test the standalone Gecko application on Linux")
    parser.add_argument("package", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="peaks-standalone-test-") as directory:
        temporary = Path(directory)
        certificate = temporary / "cert.pem"
        key = temporary / "key.pem"
        subprocess.run(["openssl", "req", "-x509", "-newkey", "rsa:2048",
                        "-nodes", "-days", "1", "-subj", "/CN=127.0.0.1",
                        "-addext", "subjectAltName=IP:127.0.0.1",
                        "-keyout", str(key), "-out", str(certificate)],
                       check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        with (ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server,
              ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as tls_server):
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(certificate, key)
            tls_server.socket = context.wrap_socket(tls_server.socket, server_side=True)
            threads = []
            for fixture in (server, tls_server):
                fixture.requests = []
                thread = Thread(target=fixture.serve_forever, daemon=True)
                thread.start()
                threads.append(thread)
            try:
                check(args.package.resolve(), temporary, server, tls_server)
            finally:
                for fixture, thread in zip((server, tls_server), threads):
                    fixture.shutdown()
                    thread.join()


if __name__ == "__main__":
    main()
