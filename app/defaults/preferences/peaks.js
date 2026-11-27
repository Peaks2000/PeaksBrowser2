// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.

pref("toolkit.defaultChromeURI", "chrome://peaks/content/shell.xhtml");
pref("toolkit.defaultChromeFeatures", "chrome,dialog=no,all");

pref("peaks.homepage", "https://www.peaks2000.com");
pref("peaks.newTabURL", "");
pref("peaks.appearance", "system");
pref("peaks.restoreSession", false);
pref("peaks.session", "[]");

pref("browser.tabs.remote.autostart", true);
pref("fission.autostart", true);
pref("dom.security.https_only_mode", true);
pref("dom.security.https_only_mode_pbm", true);
pref("dom.security.https_only_mode.upgrade_local", false);
pref("dom.security.https_only_mode.upgrade_onion", true);
pref("dom.security.https_only_mode_send_http_background_request", false);
pref("network.lna.enabled", true);
pref("network.lna.blocking", true);
pref("network.lna.block_insecure_contexts", true);
pref("network.lna.allow_top_level_navigation", false);
pref("network.lna.local-network-to-localhost.skip-checks", false);
pref("network.lna.websocket.enabled", true);
pref("network.proxy.no_proxies_on", "localhost, 127.0.0.0/8, ::1, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, fc00::/7, fe80::/10");
pref("privacy.trackingprotection.enabled", true);
pref("privacy.trackingprotection.cryptomining.enabled", true);
pref("privacy.trackingprotection.fingerprinting.enabled", true);
pref("privacy.trackingprotection.socialtracking.enabled", true);
pref("privacy.trackingprotection.pbmode.enabled", true);
pref("network.cookie.cookieBehavior", 5);
pref("browser.safebrowsing.phishing.enabled", true);
pref("browser.safebrowsing.malware.enabled", true);
pref("browser.safebrowsing.downloads.enabled", true);
pref("browser.download.always_ask_before_handling_new_types", false);
pref("browser.download.force_save_internally_handled_attachments", true);
pref("browser.download.useDownloadDir", true);
pref("browser.download.folderList", 1);
pref("extensions.allowPrivateBrowsingByDefault", false);
pref("pdfjs.disabled", true);
pref("network.protocol-handler.external-default", false);
pref("network.protocol-handler.external.mailto", false);
pref("network.protocol-handler.external.file", false);

pref("datareporting.policy.dataSubmissionEnabled", false);
pref("datareporting.healthreport.uploadEnabled", false);
pref("datareporting.usage.uploadEnabled", false);
pref("toolkit.telemetry.enabled", false);
pref("toolkit.telemetry.unified", false);
pref("toolkit.telemetry.archive.enabled", false);
pref("app.update.enabled", false);
