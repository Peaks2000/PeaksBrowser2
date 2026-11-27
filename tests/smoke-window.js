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

    const { SafeBrowsing } = ChromeUtils.importESModule("resource://gre/modules/SafeBrowsing.sys.mjs");
    if (!SafeBrowsing.initialized) {
      fail("Gecko Safe Browsing did not initialize");
    }

    await waitFor(() => active?.selection.textContent === "Standalone Gecko fixture", "Gecko did not load the fixture or update the page title");
    if (!active.browser.isRemoteBrowser || !active.browser.remoteType.startsWith("webIsolated=")) {
      fail("The web tab is outside Gecko’s isolated content process");
    }
    if (get("address").value !== source + "/start" || get("connection").textContent !== "Local HTTP") {
      fail("The address bar or local HTTP indicator did not update");
    }

    const tab = active;
    const nextPath = "/native-navigation/https://example.test";
    get("address").value = source.slice("http://".length) + nextPath;
    get("address-form").requestSubmit();
    await waitFor(() => tab.browser.currentURI?.spec === source + nextPath, "Native address dispatch did not load a schemeless web address");
    await waitFor(() => !get("back").disabled, "Back remained disabled after navigating");
    get("back").click();
    await waitFor(() => tab.browser.currentURI?.spec === source + "/start", "Native back dispatch did not restore the first page");
    await waitFor(() => !get("forward").disabled, "Forward remained disabled after going back");
    get("forward").click();
    await waitFor(() => tab.browser.currentURI?.spec === source + nextPath, "Native forward dispatch did not restore the next page");
    if (runGecko(tab.browser, Command.OPEN_SETTINGS)) {
      fail("A web view accepted a privileged Settings command");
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
    get("key-find").doCommand();
    if (get("find-bar").hidden || tabs.length !== 3) {
      fail("Find bar or tab creation failed");
    }
    active.entry.querySelector(".tab-close").click();
    if (active.browser !== settings || tabs.length !== 2) {
      fail("The tab close action did not select a neighboring tab");
    }
    get("downloads").click();
    await waitFor(() => !!active.browser.contentDocument?.getElementById("items"), "Downloads manager did not open");

    const downloadPanel = active.browser;
    createTab(safeWebURI(source + "/download"));
    const list = downloadPanel.contentDocument.getElementById("items");
    await waitFor(() => list.querySelector("li progress:not([hidden])"), "No progress was shown for the active download");
    list.querySelector("li button").click();
    await waitFor(() => list.textContent.includes("fixture.bin · Canceled"), "Cancel did not stop the download");

    createTab(safeWebURI(source + "/completed-download"));
    await waitFor(() => list.textContent.includes("fixture.sh · Complete"), "Completed download was missing");
    let promptShown = false;
    const observe = {
      observe(dialog, topic) {
        if (topic !== "domwindowopened") {
          return;
        }
        dialog.addEventListener("load", () => {
          const panel = dialog.document.querySelector("dialog");
          const text = dialog.document.getElementById("infoBody")?.textContent;
          if (panel && text?.includes("fixture.sh") && text.includes("can run code")) {
            promptShown = true;
            panel.cancelDialog();
          }
        }, { once: true });
      },
    };
    Services.ww.registerNotification(observe);
    try {
      list.querySelector("li button:not([hidden])").click();
      await waitFor(() => promptShown, "The file-launch warning was not shown");
    } finally {
      Services.ww.unregisterNotification(observe);
    }

    const testHost = source.replace("127.0.0.1", "no-exemption.test");
    const publicTab = createTab(safeWebURI(testHost + "/public"));
    await waitFor(() => publicTab.uri?.scheme === "https", "A hostname resolving to loopback escaped HTTPS-only mode");

    const redirectTab = createTab(safeWebURI(source + "/redirect-public"));
    await waitFor(() => redirectTab.uri?.scheme === "https", "A redirect to a public hostname escaped HTTPS-only mode");

    const badCertificate = Services.prefs.getStringPref("peaks.test.tls");
    const tlsTab = createTab(safeWebURI(badCertificate));
    await waitFor(() => tlsTab.browser.documentURI?.spec.startsWith("about:certerror"), "Gecko did not report the untrusted TLS certificate");
    if (get("connection").textContent === "HTTPS") {
      fail("An invalid connection was displayed as secure");
    }

    Services.prefs.savePrefFile(null);
    dump("PEAKS_SMOKE_PASS\n");
  })().catch(error => { dump(`PEAKS_SMOKE_FAIL ${error.message}\n${error.stack || error}\n`); });
}, { once: true });
