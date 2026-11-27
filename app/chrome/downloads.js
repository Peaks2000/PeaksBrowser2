// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

"use strict";

const { Downloads } = ChromeUtils.importESModule("resource://gre/modules/Downloads.sys.mjs");
const listNode = document.getElementById("items");
const empty = document.getElementById("empty");
const rows = new Map();

function update(download) {
  let row = rows.get(download);
  if (!row) {
    const item = document.createElement("li");
    const label = document.createElement("p");
    const progress = document.createElement("progress");
    const cancel = document.createElement("button");
    cancel.textContent = "Cancel";
    cancel.type = "button";
    cancel.addEventListener("click", async () => {
      await download.cancel();
      await download.removePartialData();
    });
    const open = document.createElement("button");
    open.textContent = "Open";
    open.type = "button";
    open.addEventListener("click", () => {
      download.launch({ useSystemDefault: true }).catch(error => {
        console.error(error);
        Services.prompt.alert(window, "Could Not Open File", "The system did not open this download.");
      });
    });
    row = { item, label, progress, cancel, open };
    item.append(label, progress, cancel, open);
    listNode.prepend(item);
    rows.set(download, row);
  }
  const filename = PathUtils.filename(download.target.path);
  const status = download.succeeded ? "Complete" : download.canceled ? "Canceled" :
    download.error ? "Failed" : "";
  row.label.textContent = status ? `${filename} · ${status}` : filename;
  row.progress.setAttribute("aria-label", filename);
  row.progress.hidden = download.stopped;
  row.cancel.hidden = download.stopped;
  row.open.hidden = !download.succeeded;
  if (download.hasProgress) {
    row.progress.max = 100;
    row.progress.value = download.progress;
  } else {
    row.progress.removeAttribute("value");
  }
  empty.hidden = rows.size > 0;
}

const view = {
  onDownloadAdded: update,
  onDownloadChanged: update,
  onDownloadRemoved(download) {
    rows.get(download)?.item.remove();
    rows.delete(download);
    empty.hidden = rows.size > 0;
  },
};
const updateTheme = () => { document.documentElement.dataset.appearance = Services.prefs.getStringPref("peaks.appearance"); };
updateTheme();
Services.prefs.addObserver("peaks.appearance", updateTheme);

Downloads.getList(Downloads.ALL).then(list => {
  list.addView(view);
  window.addEventListener("unload", () => {
    list.removeView(view);
  }, { once: true });
}).catch(console.error);
window.addEventListener("unload", () => Services.prefs.removeObserver("peaks.appearance", updateTheme), { once: true });
