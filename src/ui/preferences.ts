import type { AppendMode, MaiMemoNotepad, TranslateEngine, TranslateMode, ZoteroLike } from "../core/types";
import type { MaiMemoManager } from "../services/maimemo";
import type { TranslatorService } from "../services/translator";
import { getConfig, setPref } from "../utils/prefs";

interface PrefWindow extends Window {
  Zotero?: ZoteroLike;
}

function getEl<T extends HTMLElement>(doc: Document, id: string): T | null {
  return doc.getElementById(id) as T | null;
}

function setStatus(
  banner: HTMLElement | null,
  message: string,
  kind: "info" | "success" | "error",
): void {
  if (!banner) return;
  banner.hidden = false;
  banner.textContent = message;
  banner.className = `momo-pref-status is-${kind}`;
}

function getRuntimeServices(zotero?: ZoteroLike): {
  manager: MaiMemoManager | null;
  translator: TranslatorService | null;
} {
  const api = zotero?.MomoTranslate;
  return {
    manager: (api?.getManager?.() as MaiMemoManager | undefined) ?? null,
    translator: (api?.getTranslator?.() as TranslatorService | undefined) ?? null,
  };
}

function initPreferences(win: PrefWindow): void {
  const doc = win.document;
  const createOption = () => doc.createElementNS("http://www.w3.org/1999/xhtml", "option") as HTMLOptionElement;
  const root = doc.getElementById("momo-translate-pref-pane");
  if (!root || root.getAttribute("data-momo-inited") === "true") {
    return;
  }
  root.setAttribute("data-momo-inited", "true");

  const zotero = win.Zotero ?? (globalThis as { Zotero?: ZoteroLike }).Zotero;
  const config = getConfig(zotero);

  const tokenInput = getEl<HTMLInputElement>(doc, "momo-token-input");
  const tokenToggle = getEl<HTMLButtonElement>(doc, "momo-token-toggle");
  const testConnectBtn = getEl<HTMLButtonElement>(doc, "momo-test-connect");
  const statusBanner = getEl<HTMLDivElement>(doc, "momo-status-banner");
  const notepadSelect = getEl<HTMLSelectElement>(doc, "momo-notepad-select");
  const refreshCacheBtn = getEl<HTMLButtonElement>(doc, "momo-refresh-cache");
  const newNotepadInput = getEl<HTMLInputElement>(doc, "momo-new-notepad-title");
  const firstWordInput = getEl<HTMLInputElement>(doc, "momo-new-notepad-word");
  const createNotepadBtn = getEl<HTMLButtonElement>(doc, "momo-create-notepad");

  const autoAddCheck = getEl<HTMLInputElement>(doc, "momo-auto-add");
  const lemmatizeCheck = getEl<HTMLInputElement>(doc, "momo-enable-lemmatize");
  const verifyVocabCheck = getEl<HTMLInputElement>(doc, "momo-verify-vocab");
  const appendModeSelect = getEl<HTMLSelectElement>(doc, "momo-append-mode");

  const engineSelect = getEl<HTMLSelectElement>(doc, "momo-translate-engine");
  const modeSelect = getEl<HTMLSelectElement>(doc, "momo-translate-mode");
  const openaiPanel = getEl<HTMLDivElement>(doc, "momo-openai-panel");
  const openaiBaseUrlInput = getEl<HTMLInputElement>(doc, "momo-openai-base-url");
  const openaiApiKeyInput = getEl<HTMLInputElement>(doc, "momo-openai-api-key");
  const openaiModelInput = getEl<HTMLInputElement>(doc, "momo-openai-model");
  const deeplPanel = getEl<HTMLDivElement>(doc, "momo-deepl-panel");
  const deeplApiKeyInput = getEl<HTMLInputElement>(doc, "momo-deepl-api-key");
  const deeplFreeCheck = getEl<HTMLInputElement>(doc, "momo-deepl-free");

  // Populate initial values
  if (tokenInput) tokenInput.value = config.maimemoToken;
  if (autoAddCheck) autoAddCheck.checked = config.autoAdd;
  if (lemmatizeCheck) lemmatizeCheck.checked = config.enableLemmatize;
  if (verifyVocabCheck) verifyVocabCheck.checked = config.verifyInVocab;
  if (appendModeSelect) appendModeSelect.value = config.appendMode;
  if (engineSelect) engineSelect.value = config.translateEngine;
  if (modeSelect) modeSelect.value = config.translateMode;
  if (openaiBaseUrlInput) openaiBaseUrlInput.value = config.openaiBaseUrl;
  if (openaiApiKeyInput) openaiApiKeyInput.value = config.openaiApiKey;
  if (openaiModelInput) openaiModelInput.value = config.openaiModel;
  if (deeplApiKeyInput) deeplApiKeyInput.value = config.deeplApiKey;
  if (deeplFreeCheck) deeplFreeCheck.checked = config.deeplUseFreeEndpoint;

  if (notepadSelect && config.notepadId) {
    const opt = createOption();
    opt.value = config.notepadId;
    opt.textContent = config.notepadTitle || config.notepadId;
    notepadSelect.appendChild(opt);
    notepadSelect.value = config.notepadId;
  }

  const updateEnginePanels = () => {
    const eng = engineSelect?.value ?? "free";
    if (openaiPanel) openaiPanel.hidden = eng !== "openai";
    if (deeplPanel) deeplPanel.hidden = eng !== "deepl";
  };
  updateEnginePanels();

  const populateNotepads = (notepads: MaiMemoNotepad[], selectId?: string) => {
    if (!notepadSelect) return;
    notepadSelect.textContent = "";
    const placeholder = createOption();
    placeholder.value = "";
    placeholder.textContent = notepads.length > 0 ? "— 请选择目标云词本 —" : "— 暂无云词本，可在下方新建 —";
    notepadSelect.appendChild(placeholder);

    for (const np of notepads) {
      const opt = createOption();
      opt.value = np.id;
      opt.textContent = `${np.title} (${np.status === "PUBLISHED" ? "已发布" : "私有"})`;
      opt.setAttribute("data-title", np.title);
      notepadSelect.appendChild(opt);
    }

    const desired = selectId ?? getConfig(zotero).notepadId;
    const matched = desired ? notepads.find((n) => n.id === desired) : undefined;
    if (matched) {
      notepadSelect.value = matched.id;
      setPref("notepadTitle", matched.title, zotero);
    } else if (notepads.length === 1) {
      notepadSelect.value = notepads[0].id;
      setPref("notepadId", notepads[0].id, zotero);
      setPref("notepadTitle", notepads[0].title, zotero);
      getRuntimeServices(zotero).manager?.invalidateCache();
    } else if (desired) {
      notepadSelect.value = "";
      setPref("notepadId", "", zotero);
      setPref("notepadTitle", "", zotero);
      getRuntimeServices(zotero).manager?.invalidateCache();
    }
  };

  // Token visibility toggle
  tokenToggle?.addEventListener("click", () => {
    if (!tokenInput || !tokenToggle) return;
    const isPassword = tokenInput.type === "password";
    tokenInput.type = isPassword ? "text" : "password";
    tokenToggle.textContent = isPassword ? "隐藏" : "显示";
  });

  // Persist Token on edit
  tokenInput?.addEventListener("input", () => {
    const val = tokenInput.value.trim();
    setPref("maimemoToken", val, zotero);
    getRuntimeServices(zotero).manager?.invalidateCache();
  });

  // Test connection & list notepads
  testConnectBtn?.addEventListener("click", async () => {
    const token = tokenInput?.value.trim() ?? "";
    if (!token) {
      setStatus(statusBanner, "请先粘贴你的墨墨开放 API Token。", "error");
      return;
    }
    setPref("maimemoToken", token, zotero);
    const { manager } = getRuntimeServices(zotero);
    if (!manager) {
      setStatus(statusBanner, "插件核心服务尚未就绪，请重启 Zotero 后重试。", "error");
      return;
    }

    testConnectBtn.disabled = true;
    setStatus(statusBanner, "正在连接墨墨开放 API 并读取云词本列表...", "info");
    try {
      const notepads = await manager.listNotepads(token);
      populateNotepads(notepads);
      setStatus(
        statusBanner,
        `连接成功！共加载 ${notepads.length} 个云词本。`,
        "success",
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatus(statusBanner, msg, "error");
    } finally {
      testConnectBtn.disabled = false;
    }
  });

  // Notepad selection change
  notepadSelect?.addEventListener("change", () => {
    const selectedId = notepadSelect.value;
    const opt = notepadSelect.selectedOptions[0];
    const title = opt?.getAttribute("data-title") || opt?.textContent || "";
    setPref("notepadId", selectedId, zotero);
    setPref("notepadTitle", selectedId ? title : "", zotero);
    getRuntimeServices(zotero).manager?.invalidateCache();
    if (selectedId) {
      setStatus(statusBanner, `已切换目标云词本：${title}`, "info");
    }
  });

  // Refresh cache
  refreshCacheBtn?.addEventListener("click", async () => {
    const token = tokenInput?.value.trim() ?? "";
    const notepadId = notepadSelect?.value ?? "";
    if (!token || !notepadId) {
      setStatus(statusBanner, "请先填写 Token 并选择目标云词本。", "error");
      return;
    }
    const { manager } = getRuntimeServices(zotero);
    if (!manager) {
      setStatus(statusBanner, "插件核心服务尚未就绪。", "error");
      return;
    }

    refreshCacheBtn.disabled = true;
    setStatus(statusBanner, "正在从墨墨拉取最新云词本内容...", "info");
    try {
      const { count, notepad } = await manager.refreshNotepadCache(token, notepadId);
      setPref("notepadTitle", notepad.title, zotero);
      setStatus(
        statusBanner,
        `缓存已刷新：「${notepad.title}」当前共包含 ${count} 个词条。`,
        "success",
      );
    } catch (err) {
      setStatus(statusBanner, err instanceof Error ? err.message : String(err), "error");
    } finally {
      refreshCacheBtn.disabled = false;
    }
  });

  // Create new notepad
  createNotepadBtn?.addEventListener("click", async () => {
    const token = tokenInput?.value.trim() ?? "";
    const title = newNotepadInput?.value.trim() || "Zotero 论文生词本";
    const firstWord = firstWordInput?.value.trim() ?? "";
    if (!token) {
      setStatus(statusBanner, "请先填写墨墨 API Token。", "error");
      return;
    }
    if (!firstWord) {
      setStatus(statusBanner, "请先填写要加入新词本的单词或短语。", "error");
      firstWordInput?.focus();
      return;
    }
    const { manager } = getRuntimeServices(zotero);
    if (!manager) {
      setStatus(statusBanner, "插件核心服务尚未就绪。", "error");
      return;
    }

    createNotepadBtn.disabled = true;
    setStatus(statusBanner, `正在创建云词本「${title}」...`, "info");
    try {
      const created = await manager.createNotepad(token, title, firstWord, getConfig(zotero).appendMode);
      if (tokenInput?.value.trim() !== token) {
        setStatus(statusBanner, "创建期间 Token 已更改，请重新加载云词本列表。", "info");
        return;
      }
      setPref("notepadId", created.id, zotero);
      setPref("notepadTitle", created.title, zotero);
      if (notepadSelect) {
        const opt = createOption();
        opt.value = created.id;
        opt.textContent = `${created.title} (私有)`;
        opt.setAttribute("data-title", created.title);
        notepadSelect.appendChild(opt);
        notepadSelect.value = created.id;
      }
      if (newNotepadInput) newNotepadInput.value = "";
      if (firstWordInput) firstWordInput.value = "";
      setStatus(statusBanner, `已创建并选中云词本「${created.title}」。`, "success");
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setStatus(statusBanner, `未确认创建成功：${detail}。请先重新加载词本列表，避免重复新建。`, "error");
    } finally {
      createNotepadBtn.disabled = false;
    }
  });

  // Rules bindings
  autoAddCheck?.addEventListener("change", () => {
    setPref("autoAdd", autoAddCheck.checked, zotero);
  });
  lemmatizeCheck?.addEventListener("change", () => {
    setPref("enableLemmatize", lemmatizeCheck.checked, zotero);
  });
  verifyVocabCheck?.addEventListener("change", () => {
    setPref("verifyInVocab", verifyVocabCheck.checked, zotero);
  });
  appendModeSelect?.addEventListener("change", () => {
    const val: AppendMode = appendModeSelect.value === "flat" ? "flat" : "date_section";
    setPref("appendMode", val, zotero);
  });

  // Translator bindings
  engineSelect?.addEventListener("change", () => {
    const val = engineSelect.value;
    const engine: TranslateEngine = val === "openai" || val === "deepl" ? val : "free";
    setPref("translateEngine", engine, zotero);
    updateEnginePanels();
    getRuntimeServices(zotero).translator?.clearCache();
  });
  modeSelect?.addEventListener("change", () => {
    const mode: TranslateMode = modeSelect.value === "word_only" ? "word_only" : "all";
    setPref("translateMode", mode, zotero);
  });
  openaiBaseUrlInput?.addEventListener("input", () => {
    setPref("openaiBaseUrl", openaiBaseUrlInput.value.trim(), zotero);
    getRuntimeServices(zotero).translator?.clearCache();
  });
  openaiApiKeyInput?.addEventListener("input", () => {
    setPref("openaiApiKey", openaiApiKeyInput.value.trim(), zotero);
  });
  openaiModelInput?.addEventListener("input", () => {
    setPref("openaiModel", openaiModelInput.value.trim(), zotero);
    getRuntimeServices(zotero).translator?.clearCache();
  });
  deeplApiKeyInput?.addEventListener("input", () => {
    setPref("deeplApiKey", deeplApiKeyInput.value.trim(), zotero);
  });
  deeplFreeCheck?.addEventListener("change", () => {
    setPref("deeplUseFreeEndpoint", deeplFreeCheck.checked, zotero);
  });
}

// Zotero loads scripts in a sandbox before inserting the pane and dispatching a non-bubbling load.
function onPaneLoad(event: Event): void {
  if (event.target !== document.getElementById("momo-translate-pref-pane")) return;
  document.removeEventListener("load", onPaneLoad, true);
  initPreferences(window);
}

if (document.getElementById("momo-translate-pref-pane")) {
  initPreferences(window);
} else {
  document.addEventListener("load", onPaneLoad, true);
}
