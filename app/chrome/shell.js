// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

"use strict";

const NS_XUL = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";
const NS_HTML = "http://www.w3.org/1999/xhtml";
const SETTINGS = "about:settings";
const DOWNLOADS = "chrome://peaks/content/downloads.xhtml";
const SYSTEM = Services.scriptSecurityManager.getSystemPrincipal();
const get = id => document.getElementById(id);
const tabs = [];
let active = null;
let menuTab = null;
let nextId = 0;
let saveTimer;
let addressEditing = false;

function safeWebURI(input, guessScheme = false) {
  let value = input.trim();
  if (!value || /[\x00-\x1f\x7f]/.test(value)) {
    return null;
  }
  if (guessScheme && !/^[a-z][\w+.-]*:\/\//i.test(value)) {
    if (/^(javascript|data|file|chrome|resource|about|moz-extension|view-source):/i.test(value)) {
      return null;
    }
    value = "http://" + value;
  }
  try {
    const uri = Services.io.newURI(value);
    return (uri.schemeIs("http") || uri.schemeIs("https")) && !uri.userPass ? uri : null;
  } catch {
    return null;
  }
}

function defaultURL() {
  return Services.prefs.getStringPref("peaks.newTabURL") ||
    Services.prefs.getStringPref("peaks.homepage");
}

function localLiteral(host) {
  if (host === "localhost" || host === "::1") {
    return true;
  }
  if (host.includes(":")) {
    return /^(f[cd]|fe[89ab])/i.test(host);
  }
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    return false;
  }
  const [a, b] = host.split(".").map(Number);
  return a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168);
}

function label(tab, value) {
  const name = tab.alias || value || (tab.kind === "web" ? "New Tab" : tab.kind);
  tab.selection.textContent = name;
  tab.selection.title = name;
}

function updateNavigation(force = false) {
  const browser = active?.browser;
  const web = active?.kind === "web";
  if (!browser) {
    return;
  }
  const uri = active.uri;
  if (force || !addressEditing) {
    get("address").value = web ? uri?.displaySpec ?? "" :
      active.kind === "Settings" ? SETTINGS : "about:downloads";
  }
  get("back").disabled = !web || !browser.canGoBack;
  get("forward").disabled = !web || !browser.canGoForward;
  get("reload").disabled = !web;
  get("find").disabled = !web;

  const indicator = get("connection");
  let text = "";
  try {
    if (web && uri?.schemeIs("http")) {
      text = localLiteral(uri.asciiHost) ? "Local HTTP" : "HTTP";
    }
    if (web && uri?.schemeIs("https") &&
        (browser.securityUI.state & Ci.nsIWebProgressListener.STATE_IS_SECURE)) {
      text = "HTTPS";
    }
  } catch {}
  indicator.textContent = text;
  indicator.hidden = !text;
}

function persist() {
  clearTimeout(saveTimer);
  const session = tabs.filter(t => t.kind === "web" && t.uri).slice(0, 30)
    .map(t => ({ url: t.uri.spec, alias: t.alias, active: t === active }));
  Services.prefs.setStringPref("peaks.session", JSON.stringify(session));
}

function queueSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persist, 300);
}

function attachBrowser(tab) {
  const browser = document.createElementNS(NS_XUL, "browser");
  browser.setAttribute("flex", "1");
  browser.id = `view-${tab.id}`;
  browser.setAttribute("hidden", "true");
  if (tab.kind === "web") {
    browser.setAttribute("type", "content");
    browser.setAttribute("remote", "true");
    browser.setAttribute("maychangeremoteness", "true");
    if (tab.uri) {
      const remoteType = ChromeUtils.predictRemoteTypeForURI(tab.uri, { remoteSubframes: true });
      if (remoteType?.startsWith("web")) {
        browser.setAttribute("remoteType", remoteType);
      }
    }
  } else {
    browser.setAttribute("type", "chrome");
  }
  tab.browser = browser;
  get("views").append(browser);

  if (tab.kind !== "web") {
    const url = tab.kind === "Settings" ? SETTINGS : DOWNLOADS;
    browser.loadURI(Services.io.newURI(url), { triggeringPrincipal: SYSTEM });
    return;
  }

  function captureTitle() {
    const title = browser.browsingContext?.currentWindowGlobal?.documentTitle ||
      browser.contentTitle || tab.uri?.displayHost;
    label(tab, title);
  }
  const listener = {
    QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
    onLocationChange(progress, request, uri) {
      if (!progress.isTopLevel) {
        return;
      }
      if (uri.schemeIs("https") || uri.schemeIs("http")) {
        tab.uri = uri;
      }
      if (active === tab) {
        updateNavigation();
      }
      queueSave();
    },
    onSecurityChange() {
      if (active === tab) {
        updateNavigation();
      }
    },
    onStateChange(progress, request, flags) {
      if (progress.isTopLevel && flags & Ci.nsIWebProgressListener.STATE_STOP) {
        captureTitle();
        if (active === tab) {
          updateNavigation();
        }
      }
    },
  };
  tab.listener = listener;
  browser.addEventListener("DOMTitleChanged", captureTitle);
  browser.addProgressListener(listener, Ci.nsIWebProgress.NOTIFY_LOCATION |
    Ci.nsIWebProgress.NOTIFY_SECURITY | Ci.nsIWebProgress.NOTIFY_STATE_WINDOW);
  loadWeb(tab, tab.uri);
}

function loadWeb(tab, uri) {
  if (!uri) {
    return;
  }
  tab.uri = uri;
  if (tab === active) {
    updateNavigation(true);
  }
  tab.browser.loadURI(uri, {
    triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}),
  });
}

function select(tab) {
  if (active) {
    active.entry.classList.remove("selected");
    active.selection.setAttribute("aria-selected", "false");
    active.browser?.setAttribute("hidden", "true");
    active.browser?.removeAttribute("primary");
  }
  if (!tab.browser) {
    attachBrowser(tab);
  }
  active = tab;
  tab.entry.classList.add("selected");
  tab.selection.setAttribute("aria-selected", "true");
  tab.browser.removeAttribute("hidden");
  if (tab.kind === "web") {
    tab.browser.setAttribute("primary", "true");
  }
  addressEditing = false;
  get("find-bar").hidden = true;
  updateNavigation(true);
  queueSave();
}

function createTab(uri, { kind = "web", alias = "", foreground = true } = {}) {
  const id = ++nextId;
  const entry = document.createElementNS(NS_HTML, "div");
  entry.className = "tab";
  const selection = document.createElementNS(NS_HTML, "button");
  selection.type = "button";
  selection.className = "tab-select";
  selection.setAttribute("role", "tab");
  selection.setAttribute("aria-controls", `view-${id}`);
  selection.setAttribute("aria-selected", "false");
  const close = document.createElementNS(NS_HTML, "button");
  close.type = "button";
  close.className = "tab-close";
  close.textContent = "×";
  close.setAttribute("aria-label", "Close tab");
  const tab = { id, entry, selection, browser: null, listener: null, uri, kind, alias };
  selection.addEventListener("click", () => select(tab));
  close.addEventListener("click", () => closeTab(tab));
  entry.addEventListener("contextmenu", event => {
    event.preventDefault();
    menuTab = tab;
    get("tab-menu").openPopupAtScreen(event.screenX, event.screenY, true);
  });
  label(tab, uri?.displayHost);
  entry.append(selection, close);
  get("tabs").append(entry);
  tabs.push(tab);
  if (foreground) {
    select(tab);
  }
  return tab;
}

function closeTab(tab) {
  const index = tabs.indexOf(tab);
  if (index < 0) {
    return;
  }
  tabs.splice(index, 1);
  tab.entry.remove();
  if (tab.listener) {
    tab.browser.removeProgressListener(tab.listener);
  }
  tab.browser?.remove();
  if (active === tab) {
    active = null;
    const next = tabs[index] ?? tabs[index - 1];
    if (next) {
      select(next);
    } else {
      createTab(safeWebURI(defaultURL()));
    }
  }
  queueSave();
}

function internalTab(kind) {
  const existing = tabs.find(tab => tab.kind === kind);
  if (existing) {
    select(existing);
  } else {
    createTab(null, { kind });
  }
}

function rename(tab) {
  if (!tab || !tabs.includes(tab)) {
    return;
  }
  const input = { value: tab.alias || tab.selection.textContent };
  if (Services.prompt.prompt(window, "Rename Tab", "Tab name", input, null, { value: false })) {
    tab.alias = Array.from(input.value.trim().replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ""))
      .slice(0, 60).join("");
    label(tab, tab.browser?.contentTitle || tab.uri?.displayHost);
    queueSave();
  }
}

function find(next, reverse = false) {
  const finder = active?.kind === "web" ? active.browser.finder : null;
  const value = get("find-input").value;
  if (finder && value) {
    if (next) {
      finder.findAgain(reverse, false, false);
    } else {
      finder.fastFind(value, false, false);
    }
  }
}

function toggleFind() {
  if (active?.kind === "web") {
    get("find-bar").hidden = false;
    get("find-input").focus();
    get("find-input").select();
  }
}

function updateFullscreen() {
  get("full-screen-edge").hidden = !window.fullScreen;
  get("navigation").hidden = window.fullScreen;
}

function restoreTabs() {
  if (!Services.prefs.getBoolPref("peaks.restoreSession")) {
    return null;
  }
  try {
    const saved = JSON.parse(Services.prefs.getStringPref("peaks.session"));
    if (!Array.isArray(saved)) {
      return null;
    }
    let selected = null;
    for (const value of saved.slice(0, 30)) {
      if (typeof value?.url === "string") {
        const uri = safeWebURI(value.url);
        if (uri) {
          const alias = typeof value.alias === "string" ? Array.from(value.alias).slice(0, 60).join("") : "";
          const restored = createTab(uri, { alias, foreground: false });
          if (value.active) {
            selected = restored;
          }
        }
      }
    }
    return selected ?? tabs[0];
  } catch {
    return null;
  }
}

function updateTheme() {
  document.documentElement.setAttribute("appearance", Services.prefs.getStringPref("peaks.appearance"));
}

window.addEventListener("load", () => {
  const { installDownloadApproval } = ChromeUtils.importESModule(
    "chrome://peaks/content/download-approval.sys.mjs"
  );
  installDownloadApproval();
  const { SafeBrowsing } = ChromeUtils.importESModule("resource://gre/modules/SafeBrowsing.sys.mjs");
  SafeBrowsing.init();

  const handlers = {
    back: () => active?.browser.goBack(),
    forward: () => active?.browser.goForward(),
    "new-tab": () => createTab(safeWebURI(defaultURL())),
    reload: () => active?.kind === "web" && active.browser.reload(),
    fullscreen: () => { window.fullScreen = !window.fullScreen; updateFullscreen(); },
    find: toggleFind,
    downloads: () => internalTab("Downloads"),
    settings: () => internalTab("Settings"),
    "find-previous": () => find(true, true),
    "find-close": () => { get("find-bar").hidden = true; },
  };
  for (const [id, handler] of Object.entries(handlers)) {
    get(id).addEventListener("click", handler);
  }
  get("rename-tab").addEventListener("command", () => rename(menuTab));
  get("close-tab").addEventListener("command", () => menuTab && closeTab(menuTab));
  get("find-input").addEventListener("input", () => find(false));
  get("find-bar").addEventListener("submit", event => { event.preventDefault(); find(true); });

  get("address").addEventListener("input", () => {
    addressEditing = true;
    get("address").setCustomValidity("");
  });
  get("address").addEventListener("blur", () => { addressEditing = false; });
  get("address-form").addEventListener("submit", event => {
    event.preventDefault();
    const value = get("address").value;
    if (value.trim() === SETTINGS) {
      internalTab("Settings");
    } else if (value.trim() === "about:downloads") {
      internalTab("Downloads");
    } else {
      const uri = safeWebURI(value, true);
      if (!uri) {
        get("address").setCustomValidity("Enter a valid HTTP or HTTPS address.");
        get("address").reportValidity();
        return;
      }
      addressEditing = false;
      if (active.kind === "web") {
        loadWeb(active, uri);
      } else {
        createTab(uri);
      }
      active.browser.focus();
    }
  });

  const keys = {
    "new-tab": handlers["new-tab"],
    "close-tab": () => closeTab(active),
    reload: handlers.reload,
    find: toggleFind,
    address: () => { get("address").focus(); get("address").select(); },
    fullscreen: handlers.fullscreen,
  };
  for (const [id, handler] of Object.entries(keys)) {
    get(`key-${id}`).addEventListener("command", handler);
  }
  window.addEventListener("fullscreen", updateFullscreen);
  get("full-screen-edge").addEventListener("mouseenter", () => { get("navigation").hidden = false; });
  get("navigation").addEventListener("mouseleave", () => {
    if (window.fullScreen) {
      get("navigation").hidden = true;
    }
  });

  Services.prefs.addObserver("peaks.appearance", updateTheme);
  window.addEventListener("unload", () => {
    Services.prefs.removeObserver("peaks.appearance", updateTheme);
    persist();
  }, { once: true });
  updateTheme();

  let fromCommand = null;
  try {
    fromCommand = window.arguments?.[0]?.QueryInterface(Ci.nsICommandLine)
      .handleFlagWithParam("peaks-url", false);
  } catch {}
  const restored = restoreTabs();
  const start = fromCommand && safeWebURI(fromCommand);
  if (start) {
    createTab(start);
  } else if (restored) {
    select(restored);
  } else {
    createTab(safeWebURI(Services.prefs.getStringPref("peaks.homepage")));
  }
}, { once: true });
