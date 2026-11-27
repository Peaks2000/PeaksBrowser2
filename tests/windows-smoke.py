#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import subprocess
import tempfile
from threading import Thread
import time

PROBE = r"""
window.addEventListener("load", () => {
  (async () => {
    const waitUntil = async (condition, description) => {
      const deadline = Date.now() + 12000;
      while (!condition()) {
        if (Date.now() > deadline) throw new Error(description);
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    };
    try {
      if (Services.appinfo.ID !== "peaksbrowser2@peaks2000.com" ||
          !Services.appinfo.fissionAutostart) {
        throw new Error("Incorrect application identity or site isolation disabled");
      }
      await waitUntil(() => active?.selection.textContent === "Windows Gecko fixture",
        "The browser did not render the local page");
      if (!active.browser.isRemoteBrowser || !active.browser.remoteType?.startsWith("webIsolated=")) {
        throw new Error("The page was not loaded in an isolated Gecko content process");
      }
      get("settings").click();
      await waitUntil(() => active.browser.currentURI?.spec === "about:settings" &&
        active.browser.contentDocument?.getElementById("theme"), "Settings failed to open");
      await IOUtils.writeUTF8(Services.prefs.getStringPref("peaks.test.result"), "passed");
    } catch (error) {
      await IOUtils.writeUTF8(Services.prefs.getStringPref("peaks.test.result"), String(error));
    } finally {
      Services.startup.quit(Ci.nsIAppStartup.eForceQuit);
    }
  })();
}, { once: true });
"""


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        self.server.paths.append(self.path)
        document = b"<!doctype html><title>Windows Gecko fixture</title><p>Windows package test</p>"
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(document)))
        self.end_headers()
        self.wfile.write(document)


def check(installation, temporary):
    if (installation / "runtime/browser/omni.ja").exists():
        raise AssertionError("The Firefox application archive was included")
    source = installation / "app/chrome"
    shell = source / "shell.xhtml"
    original = shell.read_text(encoding="utf-8")
    shell.write_text(original.replace(
        '  <script src="chrome://peaks/content/shell.js"/>',
        '  <script src="chrome://peaks/content/shell.js"/>\n'
        '  <script src="chrome://peaks/content/install-probe.js"/>',
    ), encoding="utf-8")
    probe = source / "install-probe.js"
    probe.write_text(PROBE, encoding="utf-8")
    local = temporary / "local-app-data"
    profile = local / "PeaksBrowser2/profiles/profile-install-smoke"
    profile.mkdir(parents=True)
    result = temporary / "result.txt"
    (profile / "user.js").write_text(
        f'user_pref("peaks.test.result", {json.dumps(str(result))});\n'
        'user_pref("network.proxy.type", 0);\n',
        encoding="utf-8",
    )
    try:
        with ThreadingHTTPServer(("127.0.0.1", 0), Fixture) as server:
            server.paths = []
            server_thread = Thread(target=server.serve_forever, daemon=True)
            server_thread.start()
            command = [str(installation / "peaksbrowser2.exe"), "--profile=install-smoke",
                       f"http://127.0.0.1:{server.server_port}/installed"]
            env = {**os.environ, "LOCALAPPDATA": str(local), "MOZ_HEADLESS": "1"}
            process = subprocess.Popen(command, env=env)
            try:
                deadline = time.monotonic() + 35
                while time.monotonic() < deadline:
                    if result.is_file() and result.stat().st_size:
                        break
                    if process.poll() not in (None, 0):
                        raise RuntimeError(f"The launcher exited with status {process.returncode}")
                    time.sleep(.1)
                else:
                    raise RuntimeError(f"Browser launch timed out. Requests: {server.paths}")
                assert result.read_text() == "passed", result.read_text()
                assert "/installed" in server.paths, server.paths
                process.wait(timeout=10)
            finally:
                if process.poll() is None:
                    subprocess.run(["taskkill", "/F", "/T", "/PID", str(process.pid)],
                                   check=False, capture_output=True)
                    process.wait(timeout=10)
                server.shutdown()
                server_thread.join()
    finally:
        shell.write_text(original, encoding="utf-8")
        probe.unlink(missing_ok=True)
    print("Installed Windows browser rendered a page in its isolated Gecko process and opened settings")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("installation", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="peaks-windows-smoke-") as directory:
        check(args.installation.resolve(), Path(directory))


if __name__ == "__main__":
    main()
