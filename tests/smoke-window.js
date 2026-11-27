// This script is copied into an isolated test application by smoke.py.

"use strict";

window.addEventListener("load", () => {
  (async () => {
    const fail = message => { throw new Error(message); };
    async function waitFor(condition, description) {
      const start = Date.now();
      while (Date.now() - start < 7000) {
        if (condition()) {
          return;
        }
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      fail(description);
    }

    const source = Services.prefs.getStringPref("peaks.test.url");
    if (Services.appinfo.name !== "PeaksBrowser2" || Services.appinfo.ID !== "peaksbrowser2@peaks2000.com") {
      fail("Unexpected application identity");
    }
    if (!Services.appinfo.fissionAutostart || !Services.prefs.getBoolPref("dom.security.https_only_mode")) {
      fail("Gecko site isolation or HTTPS-only mode is disabled");
    }

    await waitFor(() => active?.selection.textContent === "Standalone Gecko fixture", "Gecko did not load the fixture or update the page title");
    if (!active.browser.isRemoteBrowser || !active.browser.remoteType.startsWith("webIsolated=")) {
      fail("The web tab is outside Gecko’s isolated content process");
    }
    if (get("address").value !== source + "/start" || get("connection").textContent !== "Local HTTP") {
      fail("The address bar or local HTTP indicator did not update");
    }

    get("settings").click();
    await waitFor(() => !!active.browser.contentDocument?.getElementById("theme"), "Settings did not open in the tab");
    if (active.browser.currentURI.spec !== "about:settings") {
      fail("Settings is not at about:settings");
    }
    const settings = active.browser;
    get("settings").click();
    if (active.browser !== settings || tabs.length !== 2) {
      fail("Settings was duplicated");
    }
    const doc = settings.contentDocument;
    await waitFor(() => doc.getElementById("homepage").value === "https://www.peaks2000.com", "Settings bindings did not initialize");
    const theme = doc.getElementById("theme");
    theme.value = "dark";
    theme.dispatchEvent(new doc.defaultView.Event("change"));
    const custom = doc.getElementById("new-tab-url");
    custom.value = source + "/new";
    custom.dispatchEvent(new doc.defaultView.Event("change"));
    await waitFor(() => document.documentElement.getAttribute("appearance") === "dark", "Shell theme did not update");

    get("new-tab").click();
    await waitFor(() => active.browser.currentURI.spec === source + "/new", "Custom new-tab URL did not load");
    get("find").click();
    if (get("find-bar").hidden || tabs.length !== 3) {
      fail("Find bar or tab creation failed");
    }
    active.entry.querySelector(".tab-close").click();
    if (active.browser !== settings || tabs.length !== 2) {
      fail("The tab close action did not select a neighboring tab");
    }
    get("downloads").click();
    await waitFor(() => !!active.browser.contentDocument?.getElementById("items"), "Downloads manager did not open");

    const testHost = source.replace("127.0.0.1", "no-exemption.test");
    const publicTab = createTab(safeWebURI(testHost + "/public"));
    await waitFor(() => publicTab.uri?.scheme === "https", "A hostname resolving to loopback escaped HTTPS-only mode");

    const redirectTab = createTab(safeWebURI(source + "/redirect-public"));
    await waitFor(() => redirectTab.uri?.scheme === "https", "A redirect to a public hostname escaped HTTPS-only mode");

    Services.prefs.savePrefFile(null);
    dump("PEAKS_SMOKE_PASS\n");
  })().catch(error => { dump(`PEAKS_SMOKE_FAIL ${error.message}\n${error.stack || error}\n`); });
}, { once: true });
