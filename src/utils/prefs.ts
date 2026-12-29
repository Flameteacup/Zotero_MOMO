import type { AppendMode, PluginConfig, TranslateEngine, TranslateMode, ZoteroLike } from "../core/types";

export const PREF_PREFIX = "extensions.zotero.momoTranslate.";

export const DEFAULT_CONFIG: PluginConfig = {
  maimemoToken: "",
  notepadId: "",
  notepadTitle: "",
  autoAdd: false,
  autoSaveGlossary: false,
  speechAccent: "en-US",
  autoSpeak: false,
  popupExpanded: false,
  popupFontSize: 13,
  popupWidth: 290,
  enableLemmatize: true,
  verifyInVocab: true,
  appendMode: "date_section",
  translateEngine: "free",
  translateMode: "all",
  openaiBaseUrl: "https://api.openai.com/v1",
  openaiApiKey: "",
  openaiModel: "gpt-4o-mini",
  deeplApiKey: "",
  deeplUseFreeEndpoint: true,
};

function getZotero(zotero?: ZoteroLike): ZoteroLike | undefined {
  if (zotero) return zotero;
  const g = globalThis as { Zotero?: ZoteroLike };
  return g.Zotero;
}

export function getPref<T>(key: keyof PluginConfig, fallback: T, zotero?: ZoteroLike): T {
  const z = getZotero(zotero);
  if (!z?.Prefs?.get) return fallback;
  try {
    const value = z.Prefs.get(`${PREF_PREFIX}${key}`, true);
    if (value === undefined || value === null) return fallback;
    return value as T;
  } catch {
    return fallback;
  }
}

export function setPref<K extends keyof PluginConfig>(
  key: K,
  value: PluginConfig[K],
  zotero?: ZoteroLike,
): void {
  const z = getZotero(zotero);
  if (!z?.Prefs?.set) return;
  z.Prefs.set(`${PREF_PREFIX}${key}`, value, true);
}

export function getConfig(zotero?: ZoteroLike): PluginConfig {
  const numericPref = (key: "popupFontSize" | "popupWidth", min: number, max: number) => {
    const value = Number(getPref(key, DEFAULT_CONFIG[key], zotero));
    return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : DEFAULT_CONFIG[key];
  };
  const appendRaw = String(getPref("appendMode", DEFAULT_CONFIG.appendMode, zotero));
  const appendMode: AppendMode = appendRaw === "flat" ? "flat" : "date_section";

  const engineRaw = String(getPref("translateEngine", DEFAULT_CONFIG.translateEngine, zotero));
  const translateEngine: TranslateEngine =
    engineRaw === "openai" || engineRaw === "deepl" ? engineRaw : "free";

  const modeRaw = String(getPref("translateMode", DEFAULT_CONFIG.translateMode, zotero));
  const translateMode: TranslateMode = modeRaw === "word_only" ? "word_only" : "all";

  return {
    maimemoToken: String(getPref("maimemoToken", DEFAULT_CONFIG.maimemoToken, zotero) ?? ""),
    notepadId: String(getPref("notepadId", DEFAULT_CONFIG.notepadId, zotero) ?? ""),
    notepadTitle: String(getPref("notepadTitle", DEFAULT_CONFIG.notepadTitle, zotero) ?? ""),
    speechAccent: getPref<string>("speechAccent", DEFAULT_CONFIG.speechAccent, zotero) === "en-GB" ? "en-GB" : "en-US",
    autoSpeak: Boolean(getPref("autoSpeak", false, zotero)),
    popupExpanded: Boolean(getPref("popupExpanded", false, zotero)),
    popupFontSize: numericPref("popupFontSize", 11, 18),
    popupWidth: numericPref("popupWidth", 210, 420),
    autoAdd: Boolean(getPref("autoAdd", DEFAULT_CONFIG.autoAdd, zotero)),
    autoSaveGlossary: Boolean(getPref("autoSaveGlossary", DEFAULT_CONFIG.autoSaveGlossary, zotero)),
    enableLemmatize: Boolean(getPref("enableLemmatize", DEFAULT_CONFIG.enableLemmatize, zotero)),
    verifyInVocab: Boolean(getPref("verifyInVocab", DEFAULT_CONFIG.verifyInVocab, zotero)),
    appendMode,
    translateEngine,
    translateMode,
    openaiBaseUrl: String(getPref("openaiBaseUrl", DEFAULT_CONFIG.openaiBaseUrl, zotero) ?? ""),
    openaiApiKey: String(getPref("openaiApiKey", DEFAULT_CONFIG.openaiApiKey, zotero) ?? ""),
    openaiModel: String(getPref("openaiModel", DEFAULT_CONFIG.openaiModel, zotero) ?? ""),
    deeplApiKey: String(getPref("deeplApiKey", DEFAULT_CONFIG.deeplApiKey, zotero) ?? ""),
    deeplUseFreeEndpoint: Boolean(
      getPref("deeplUseFreeEndpoint", DEFAULT_CONFIG.deeplUseFreeEndpoint, zotero),
    ),
  };
}
