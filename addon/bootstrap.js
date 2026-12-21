/* global Services, Zotero */

function install(_data, _reason) {
  // No-op on install
}

function uninstall(_data, _reason) {
  // No-op on uninstall
}

async function startup({ id, version, rootURI }, _reason) {
  try {
    if (typeof Zotero === "undefined") {
      return;
    }
    Services.scriptloader.loadSubScript(rootURI + "content/main.js", globalThis);
    if (globalThis.MomoTranslatePlugin && typeof globalThis.MomoTranslatePlugin.startup === "function") {
      await globalThis.MomoTranslatePlugin.startup({ id, version, rootURI });
    }
  } catch (err) {
    if (typeof Zotero !== "undefined" && typeof Zotero.logError === "function") {
      Zotero.logError(err);
    }
  }
}

function onMainWindowLoad({ window }, _reason) {
  try {
    globalThis.MomoTranslatePlugin?.onMainWindowLoad?.(window);
  } catch (err) {
    if (typeof Zotero !== "undefined" && typeof Zotero.logError === "function") {
      Zotero.logError(err);
    }
  }
}

function onMainWindowUnload({ window }, _reason) {
  try {
    globalThis.MomoTranslatePlugin?.onMainWindowUnload?.(window);
  } catch (err) {
    if (typeof Zotero !== "undefined" && typeof Zotero.logError === "function") {
      Zotero.logError(err);
    }
  }
}

async function shutdown(_data, _reason) {
  try {
    await globalThis.MomoTranslatePlugin?.shutdown?.();
  } catch (err) {
    if (typeof Zotero !== "undefined" && typeof Zotero.logError === "function") {
      Zotero.logError(err);
    }
  } finally {
    delete globalThis.MomoTranslatePlugin;
    if (typeof Zotero !== "undefined") {
      delete Zotero.MomoTranslate;
    }
  }
}
