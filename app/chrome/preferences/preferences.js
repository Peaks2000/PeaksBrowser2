// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

"use strict";

const prefs = Services.prefs;
const get = id => document.getElementById(id);
const { DownloadIntegration } = ChromeUtils.importESModule("resource://gre/modules/DownloadIntegration.sys.mjs");

function bindCheck(id, pref, inverse = false, linked = null) {
  const field = get(id);
  field.checked = prefs.getBoolPref(pref) !== inverse;
  field.disabled = prefs.prefIsLocked(pref);
  field.addEventListener("change", () => {
    const value = field.checked !== inverse;
    prefs.setBoolPref(pref, value);
    if (linked && !prefs.prefIsLocked(linked)) {
      prefs.setBoolPref(linked, value);
    }
  });
}

function bindURL(id, pref, fallback) {
  const field = get(id);
  field.value = prefs.getStringPref(pref);
  field.addEventListener("input", () => field.setCustomValidity(""));
  field.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      field.blur();
    }
  });
  field.addEventListener("change", () => {
    const input = field.value.trim();
    let output = fallback;
    if (input) {
      try {
        const url = new URL(input);
        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
          throw new Error("Invalid homepage or new tab URL");
        }
        output = url.href;
      } catch {
        field.setCustomValidity("Enter an HTTP or HTTPS address without credentials.");
        field.reportValidity();
        return;
      }
    }
    field.value = output;
    prefs.setStringPref(pref, output);
  });
}

const theme = get("theme");
theme.value = prefs.getStringPref("peaks.appearance");
function applyTheme() {
  document.documentElement.dataset.appearance = theme.value;
}
theme.addEventListener("change", () => {
  prefs.setStringPref("peaks.appearance", theme.value);
  const modes = { dark: 0, light: 1, system: 2 };
  prefs.setIntPref("browser.theme.content-theme", modes[theme.value]);
  applyTheme();
});
applyTheme();

bindURL("homepage", "peaks.homepage", "https://www.peaks2000.com");
bindURL("new-tab-url", "peaks.newTabURL", "");
bindCheck("restore", "peaks.restoreSession");
bindCheck("https-only", "dom.security.https_only_mode", false, "dom.security.https_only_mode_pbm");
bindCheck("lan", "dom.security.https_only_mode.upgrade_local", true);
bindCheck("tracking", "privacy.trackingprotection.enabled");
bindCheck("ask-location", "browser.download.useDownloadDir", true);

const cookies = get("cookies");
cookies.value = String(prefs.getIntPref("network.cookie.cookieBehavior"));
cookies.addEventListener("change", () => prefs.setIntPref("network.cookie.cookieBehavior", Number(cookies.value)));

get("clear-data").addEventListener("click", async () => {
  if (!Services.prompt.confirm(window, "Clear Browsing Data?", "Clear browsing history, cookies and cached files for this profile?")) {
    return;
  }
  const { PlacesUtils } = ChromeUtils.importESModule("resource://gre/modules/PlacesUtils.sys.mjs");
  await PlacesUtils.history.clear();
  Services.cookies.removeAll();
  Services.cache2.clear();
});

const directory = get("download-path");
DownloadIntegration.getPreferredDownloadsDirectory().then(path => {
  directory.textContent ||= path;
}).catch(console.error);

get("choose-folder").addEventListener("click", () => {
  const picker = Cc["@mozilla.org/filepicker;1"].createInstance(Ci.nsIFilePicker);
  picker.init(window.browsingContext, "Download Folder", Ci.nsIFilePicker.modeGetFolder);
  picker.open(result => {
    if (result === Ci.nsIFilePicker.returnOK && picker.file) {
      prefs.setComplexValue("browser.download.dir", Ci.nsIFile, picker.file);
      prefs.setIntPref("browser.download.folderList", 2);
      directory.textContent = picker.file.path;
    }
  });
});
