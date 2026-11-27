// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

const { DownloadIntegration } = ChromeUtils.importESModule(
  "resource://gre/modules/DownloadIntegration.sys.mjs"
);

const DANGEROUS_EXTENSIONS = /\.(?:app|appimage|bat|cmd|com|command|deb|desktop|dmg|exe|hta|jar|js|lnk|msi|msp|pkg|pl|ps1|py|rpm|scr|sh|vbs|wsf)$/i;
const DANGEROUS_TYPES = /executable|shellscript|javascript|installer|msdownload|powershell/i;
const DISPLAY_CONTROLS = /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g;
let installed = false;

function display(text, max = 160) {
  return Array.from((text ?? "").replace(DISPLAY_CONTROLS, "")).slice(0, max).join("");
}

export function installDownloadApproval() {
  if (installed) {
    return;
  }
  installed = true;
  const launch = DownloadIntegration.launchDownload;
  DownloadIntegration.launchDownload = async function (download, options) {
    // Gecko can call this method after finishing an automatically handled download.
    if (download.launchWhenSucceeded || !download.succeeded) {
      download.launchWhenSucceeded = false;
      return;
    }
    const owner = Services.wm.getMostRecentWindow("navigator:browser");
    if (!owner || owner.closed) {
      return;
    }

    const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
    file.initWithPath(download.target.path);
    const filename = display(file.leafName);
    const type = display(download.contentType, 100) || "Unknown file type";
    const dangerous = file.isExecutable() || DANGEROUS_EXTENSIONS.test(file.leafName) ||
      DANGEROUS_TYPES.test(type);

    let source = "";
    try {
      const uri = Services.io.newURI(download.source.url);
      if (uri.schemeIs("https") || uri.schemeIs("http")) {
        source = display(uri.prePath);
      }
    } catch {}
    const details = [
      filename, type, source,
      dangerous ? "This file can run code on your computer. Open it only if you trust its source." : "",
    ].filter(Boolean);

    const prompt = Ci.nsIPromptService;
    const flags = (prompt.BUTTON_POS_0 * prompt.BUTTON_TITLE_IS_STRING) |
      (prompt.BUTTON_POS_1 * prompt.BUTTON_TITLE_CANCEL) |
      prompt.BUTTON_POS_1_DEFAULT | prompt.BUTTON_DELAY_ENABLE;
    const decision = Services.prompt.confirmEx(owner,
      dangerous ? "Run Potentially Dangerous File?" : "Open in an External Application?",
      details.join("\n"), flags, dangerous ? "Run File" : "Open File", null, null,
      null, { value: false });
    if (decision === 0) {
      await launch.call(this, download, options);
    }
  };
}
