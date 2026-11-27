// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

const { ctypes } = ChromeUtils.importESModule("resource://gre/modules/ctypes.sys.mjs");
const nativeFile = Services.dirsvc.get("GreBinD", Ci.nsIFile);
nativeFile.append(ctypes.libraryName("peaks_gecko_bridge"));
const library = ctypes.open(nativeFile.path);
const uint = ctypes.uint32_t;
const text = [ctypes.char16_t.ptr, ctypes.size_t];
const GeckoCall = ctypes.FunctionType(ctypes.default_abi, uint, [uint]).ptr;

function declare(name, ...args) {
  return library.declare("peaks_gecko_" + name, ctypes.default_abi, uint, ...args);
}

if (declare("abi_version")() !== 1) {
  throw new Error("The PeaksBrowser2 native Gecko connector ABI does not match");
}

const addressPlan = declare("address_plan", ...text, uint);
const webScheme = declare("web_scheme", ...text, uint);
const remoteTypeAllowed = declare("remote_type", ...text);
const connectionLabel = declare("connection", ...text, uint, uint);
const dispatch = declare("dispatch", uint, uint, uint, GeckoCall);
const progressActions = declare("progress", uint, uint, uint);

export const SETTINGS = "about:settings";
const DOWNLOADS = "chrome://peaks/content/downloads.xhtml";
const XUL = "http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul";
const SYSTEM_PRINCIPAL = Services.scriptSecurityManager.getSystemPrincipal();
const WEB = 1;
const INTERNAL = 2;
const PROGRESS_LOCATION = 1;
const PROGRESS_SECURITY = 2;
const PROGRESS_STOP = 3;
const NOTIFY_NAVIGATION = 1;
const STORE_LOCATION = 2;
const NOTIFY_TITLE = 4;
const SAVE_SESSION = 8;

export const Command = Object.freeze({
  LOAD_WEB: 1,
  BACK: 2,
  FORWARD: 3,
  RELOAD: 4,
  FIND: 5,
  FIND_NEXT: 6,
  FIND_PREVIOUS: 7,
  FOCUS: 8,
  OPEN_SETTINGS: 9,
  OPEN_DOWNLOADS: 10,
});

function isWebURI(uri) {
  if (!uri) {
    return false;
  }
  const scheme = uri.scheme;
  if (scheme !== "http" && scheme !== "https") {
    return false;
  }
  return webScheme(scheme, scheme.length, Number(Boolean(uri.userPass))) === 1;
}

export function webAddress(input, inferScheme = false) {
  const value = input.trim();
  try {
    const plan = addressPlan(value, value.length, Number(inferScheme));
    if (plan === 0) {
      return null;
    }
    const uri = Services.io.newURI(plan === 2 ? "http://" + value : value);
    return isWebURI(uri) ? uri : null;
  } catch {
    return null;
  }
}

export function createView(document, id, uri, web) {
  const browser = document.createElementNS(XUL, "browser");
  browser.id = id;
  browser.setAttribute("flex", "1");
  browser.setAttribute("hidden", "true");
  browser.setAttribute("type", web ? "content" : "chrome");
  if (web) {
    browser.setAttribute("remote", "true");
    browser.setAttribute("maychangeremoteness", "true");
    if (uri) {
      const candidate = ChromeUtils.predictRemoteTypeForURI(uri, { remoteSubframes: true });
      if (candidate && remoteTypeAllowed(candidate, candidate.length)) {
        browser.setAttribute("remoteType", candidate);
      }
    }
  }
  return browser;
}

function geckoOperation(browser, command, value) {
  switch (command) {
    case Command.LOAD_WEB: {
      // A trusted address-bar navigation counts as user interaction with the
      // previous history entry. Preserve Gecko's protections for page-created
      // entries and keep the actual network load under a null principal.
      const history = browser.browsingContext.sessionHistory;
      if (history?.index >= 0) {
        history.getEntryAtIndex(history.index).hasUserInteraction = true;
      }
      browser.loadURI(value, {
        triggeringPrincipal: Services.scriptSecurityManager.createNullPrincipal({}),
      });
      break;
    }
    case Command.OPEN_SETTINGS:
    case Command.OPEN_DOWNLOADS:
      browser.loadURI(Services.io.newURI(command === Command.OPEN_SETTINGS ? SETTINGS : DOWNLOADS),
        { triggeringPrincipal: SYSTEM_PRINCIPAL });
      break;
    case Command.BACK:
      browser.goBack();
      break;
    case Command.FORWARD:
      browser.goForward();
      break;
    case Command.RELOAD:
      browser.reload();
      break;
    case Command.FIND:
      browser.finder?.fastFind(value, false, false);
      break;
    case Command.FIND_NEXT:
    case Command.FIND_PREVIOUS:
      browser.finder?.findAgain(command === Command.FIND_PREVIOUS, false, false);
      break;
    case Command.FOCUS:
      browser.focus();
      break;
  }
}

export function runGecko(browser, command, value) {
  if (!browser) {
    return false;
  }
  const type = browser.getAttribute("type");
  const surface = type === "content" && browser.isRemoteBrowser ? WEB :
    type === "chrome" && !browser.isRemoteBrowser ? INTERNAL : 0;
  const hasValue = command === Command.LOAD_WEB ? isWebURI(value) :
    typeof value === "string" && Boolean(value.length);
  let error;
  // The connector invokes this callback at most once, on the calling thread.
  // The closure and its Gecko objects remain scoped to this call.
  const callback = GeckoCall(operation => {
    try {
      geckoOperation(browser, operation, value);
      return 1;
    } catch (exception) {
      error = exception;
      return 0;
    }
  });
  const result = dispatch(command, surface, Number(hasValue), callback);
  if (error) {
    throw error;
  }
  return result === 1;
}

export function connectionStatus(browser, uri) {
  const scheme = uri?.scheme;
  const category = scheme === "http" ? 1 : scheme === "https" ? 2 : 0;
  if (!category) {
    return "";
  }
  try {
    const host = uri.asciiHost;
    const secure = category === 2 &&
      (browser.securityUI.state & Ci.nsIWebProgressListener.STATE_IS_SECURE);
    return ["", "HTTP", "Local HTTP", "HTTPS"][
      connectionLabel(host, host.length, category, Number(Boolean(secure)))
    ];
  } catch {
    return "";
  }
}

export function observeView(browser, { location, navigation, title, save }) {
  function label() {
    title(browser.browsingContext?.currentWindowGlobal?.documentTitle || browser.contentTitle);
  }
  function update(event, topLevel, uri) {
    const actions = progressActions(event, Number(topLevel), Number(isWebURI(uri)));
    if (actions & STORE_LOCATION) {
      location(uri);
    }
    if (actions & NOTIFY_TITLE) {
      label();
    }
    if (actions & NOTIFY_NAVIGATION) {
      navigation();
    }
    if (actions & SAVE_SESSION) {
      save();
    }
  }
  const listener = {
    QueryInterface: ChromeUtils.generateQI(["nsIWebProgressListener", "nsISupportsWeakReference"]),
    onLocationChange(progress, request, uri) {
      update(PROGRESS_LOCATION, progress.isTopLevel, uri);
    },
    onSecurityChange() {
      update(PROGRESS_SECURITY, true);
    },
    onStateChange(progress, request, flags) {
      if (flags & Ci.nsIWebProgressListener.STATE_STOP) {
        update(PROGRESS_STOP, progress.isTopLevel);
      }
    },
  };
  browser.addEventListener("DOMTitleChanged", label);
  browser.addProgressListener(listener, Ci.nsIWebProgress.NOTIFY_LOCATION |
    Ci.nsIWebProgress.NOTIFY_SECURITY | Ci.nsIWebProgress.NOTIFY_STATE_WINDOW);
  return () => {
    browser.removeProgressListener(listener);
    browser.removeEventListener("DOMTitleChanged", label);
  };
}
