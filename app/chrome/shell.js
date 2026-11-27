// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

"use strict";

const NS_HTML = "http://www.w3.org/1999/xhtml";
const {
  Command, SETTINGS, connectionStatus, createView, observeView, runGecko, webAddress: safeWebURI,
} = ChromeUtils.importESModule("chrome://peaks/content/gecko-bridge.sys.mjs");
const get = id => document.getElementById(id);
const tabs = [];
let active = null;
let menuTab = null;
let nextId = 0;
let saveTimer;
let addressEditing = false;

function defaultURL() {
  return Services.prefs.getStringPref("peaks.newTabURL") ||
    Services.prefs.getStringPref("peaks.homepage");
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
  const text = web ? connectionStatus(browser, uri) : "";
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
  const web = tab.kind === "web";
  const browser = createView(document, `view-${tab.id}`, tab.uri, web);
  tab.browser = browser;
  get("views").append(browser);
  if (!web) {
    runGecko(browser, tab.kind === "Settings" ? Command.OPEN_SETTINGS : Command.OPEN_DOWNLOADS);
    return;
  }
  tab.disconnect = observeView(browser, {
    location(uri) {
      tab.uri = uri;
    },
    navigation() {
      if (active === tab) {
        updateNavigation();
      }
    },
    title(value) {
      label(tab, value || tab.uri?.displayHost);
    },
    save: queueSave,
  });
  loadWeb(tab, tab.uri);
}

function loadWeb(tab, uri) {
  if (runGecko(tab.browser, Command.LOAD_WEB, uri)) {
    tab.uri = uri;
    if (tab === active) {
      updateNavigation(true);
    }
  }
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
  const tab = { id, entry, selection, browser: null, disconnect: null, uri, kind, alias };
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
  tab.disconnect?.();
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
  const repeat = reverse ? Command.FIND_PREVIOUS : Command.FIND_NEXT;
  runGecko(active?.browser, next ? repeat : Command.FIND, get("find-input").value);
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
    back: () => runGecko(active?.browser, Command.BACK),
    forward: () => runGecko(active?.browser, Command.FORWARD),
    "new-tab": () => createTab(safeWebURI(defaultURL())),
    reload: () => runGecko(active?.browser, Command.RELOAD),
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
      runGecko(active.browser, Command.FOCUS);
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
