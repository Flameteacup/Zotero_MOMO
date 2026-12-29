import {
  formatGlossaryForAnkiTsv,
  formatGlossaryForCsv,
  formatGlossaryForMarkdown,
  getExportFileMeta,
} from "../core/glossaryExport";
import type {
  AppendMode,
  GlossaryEntry,
  GlossaryExportFormat,
  MaiMemoNotepad,
  TranslateEngine,
  TranslateMode,
  ZoteroLike,
} from "../core/types";
import { parseGlossary, serializeGlossary, type GlossaryService } from "../services/glossary";
import type { MaiMemoManager } from "../services/maimemo";
import type { TranslatorService } from "../services/translator";
import { getConfig, setPref } from "../utils/prefs";

interface PrefWindow extends Window {
  Zotero?: ZoteroLike;
}

interface FilePickerInstance {
  modeSave: number;
  modeOpen: number;
  returnOK: number;
  returnReplace: number;
  defaultString: string;
  file?: string | { path?: string } | null;
  init(win: Window, title: string, mode: number): void;
  appendFilter?(title: string, filter: string): void;
  show(): Promise<number>;
}

interface ChromeUtilsLike {
  importESModule(uri: string): { FilePicker: new () => FilePickerInstance };
}

interface IOUtilsWriteLike {
  readUTF8?(path: string): Promise<string>;
  writeUTF8?(path: string, data: string): Promise<void>;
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
  glossary: GlossaryService | null;
} {
  const api = zotero?.MomoTranslate;
  return {
    manager: (api?.getManager?.() as MaiMemoManager | undefined) ?? null,
    translator: (api?.getTranslator?.() as TranslatorService | undefined) ?? null,
    glossary: (api?.getGlossary?.() as GlossaryService | undefined) ?? null,
  };
}

async function exportGlossaryFile(
  win: PrefWindow,
  zotero: ZoteroLike | undefined,
  format: GlossaryExportFormat | "backup",
  entries: GlossaryEntry[],
): Promise<{ saved: boolean; path?: string }> {
  const content =
    format === "backup" ? serializeGlossary(entries) :
    format === "anki_tsv"
      ? formatGlossaryForAnkiTsv(entries)
      : format === "csv"
        ? formatGlossaryForCsv(entries)
        : formatGlossaryForMarkdown(entries);
  const meta = format === "backup"
    ? { filename: "zotero-glossary-" + new Date().toISOString().slice(0, 10) + ".json",
        filterLabel: "JSON 备份", filterPattern: "*.json" }
    : getExportFileMeta(format);

  const chromeUtils = (globalThis as { ChromeUtils?: ChromeUtilsLike }).ChromeUtils;
  if (!chromeUtils?.importESModule) {
    throw new Error("当前环境不支持原生文件保存对话框。");
  }

  const { FilePicker } = chromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
  const fp = new FilePicker();
  fp.init(win, `导出专业术语本（${meta.filterLabel}）`, fp.modeSave);
  fp.defaultString = meta.filename;
  fp.appendFilter?.(meta.filterLabel, meta.filterPattern);

  const rv = await fp.show();
  if (rv !== fp.returnOK && rv !== fp.returnReplace) {
    return { saved: false };
  }

  const filePath = typeof fp.file === "string" ? fp.file : fp.file?.path;
  if (!filePath) {
    throw new Error("未能获取目标导出文件路径。");
  }

  const live = getRuntimeServices(zotero).glossary?.getStoragePath();
  if (live && [live, live + ".bak", live + ".tmp", live + ".bak.tmp"].includes(filePath)) {
    throw new Error("请另选导出位置，避免覆盖正在使用的术语本或自动备份。");
  }
  const io = (globalThis as { IOUtils?: IOUtilsWriteLike }).IOUtils;
  if (typeof io?.writeUTF8 === "function") {
    await io.writeUTF8(filePath, content);
  } else if (zotero?.File?.putContentsAsync) {
    await zotero.File.putContentsAsync(filePath, content);
  } else {
    throw new Error("当前环境不支持写入导出文件。");
  }

  return { saved: true, path: filePath };
}

async function pickBackup(win: PrefWindow): Promise<string | null> {
  const { ChromeUtils, IOUtils } = globalThis as { ChromeUtils?: ChromeUtilsLike; IOUtils?: IOUtilsWriteLike };
  if (!ChromeUtils?.importESModule || !IOUtils?.readUTF8) throw new Error("当前环境暂不支持读取备份。");
  const { FilePicker } = ChromeUtils.importESModule("chrome://zotero/content/modules/filePicker.mjs");
  const fp = new FilePicker();
  fp.init(win, "选择术语本备份", fp.modeOpen);
  fp.appendFilter?.("术语本备份", "*.json;*.bak");
  if (await fp.show() !== fp.returnOK) return null;
  const path = typeof fp.file === "string" ? fp.file : fp.file?.path;
  if (!path) throw new Error("无法获取备份文件路径。");
  return IOUtils.readUTF8(path);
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

  const autoSaveGlossaryCheck = getEl<HTMLInputElement>(doc, "momo-auto-save-glossary");
  const categoryFilter = getEl<HTMLSelectElement>(doc, "momo-category-filter");
  const backupBtn = getEl<HTMLButtonElement>(doc, "momo-backup");
  const restoreBtn = getEl<HTMLButtonElement>(doc, "momo-restore");
  const glossarySummaryEl = getEl<HTMLElement>(doc, "momo-glossary-summary");
  const glossaryPathEl = getEl<HTMLElement>(doc, "momo-glossary-path");
  const glossarySearchInput = getEl<HTMLInputElement>(doc, "momo-glossary-search");
  const glossaryRefreshBtn = getEl<HTMLButtonElement>(doc, "momo-glossary-refresh");
  const exportMdBtn = getEl<HTMLButtonElement>(doc, "momo-export-md");
  const exportAnkiBtn = getEl<HTMLButtonElement>(doc, "momo-export-anki");
  const exportCsvBtn = getEl<HTMLButtonElement>(doc, "momo-export-csv");
  const glossaryClearBtn = getEl<HTMLButtonElement>(doc, "momo-glossary-clear");
  const glossaryStatusBanner = getEl<HTMLDivElement>(doc, "momo-glossary-status");
  const glossaryListEl = getEl<HTMLDivElement>(doc, "momo-glossary-list");

  const createHtml = <K extends keyof HTMLElementTagNameMap>(tag: K): HTMLElementTagNameMap[K] =>
    doc.createElementNS("http://www.w3.org/1999/xhtml", tag) as HTMLElementTagNameMap[K];

  const accentSelect = getEl<HTMLSelectElement>(doc, "momo-speech-accent");
  if (accentSelect) {
    accentSelect.value = config.speechAccent;
    accentSelect.addEventListener("change", () => {
      setPref("speechAccent", accentSelect.value === "en-GB" ? "en-GB" : "en-US", zotero);
    });
  }
  for (const [id, key] of [["momo-auto-speak", "autoSpeak"], ["momo-popup-expanded", "popupExpanded"]] as const) {
    const checkbox = getEl<HTMLInputElement>(doc, id);
    if (!checkbox) continue;
    checkbox.checked = config[key];
    checkbox.addEventListener("change", () => setPref(key, checkbox.checked, zotero));
  }
  for (const [id, key] of [["momo-popup-font", "popupFontSize"], ["momo-popup-width", "popupWidth"]] as const) {
    const input = getEl<HTMLInputElement>(doc, id);
    if (!input) continue;
    input.value = String(config[key]);
    input.addEventListener("change", () => {
      if (Number.isFinite(input.valueAsNumber)) {
        const next = Math.max(Number(input.min), Math.min(Number(input.max), Math.round(input.valueAsNumber)));
        setPref(key, next, zotero);
      }
      input.value = String(getConfig(zotero)[key]);
    });
  }

  // Populate initial values
  if (tokenInput) tokenInput.value = config.maimemoToken;
  if (autoAddCheck) autoAddCheck.checked = config.autoAdd;
  if (autoSaveGlossaryCheck) autoSaveGlossaryCheck.checked = config.autoSaveGlossary;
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
    getRuntimeServices(zotero).translator?.clearCache();
  });
  openaiModelInput?.addEventListener("input", () => {
    setPref("openaiModel", openaiModelInput.value.trim(), zotero);
    getRuntimeServices(zotero).translator?.clearCache();
  });
  deeplApiKeyInput?.addEventListener("input", () => {
    setPref("deeplApiKey", deeplApiKeyInput.value.trim(), zotero);
    getRuntimeServices(zotero).translator?.clearCache();
  });
  deeplFreeCheck?.addEventListener("change", () => {
    setPref("deeplUseFreeEndpoint", deeplFreeCheck.checked, zotero);
  });

  // Local glossary bindings
  autoSaveGlossaryCheck?.addEventListener("change", () => {
    setPref("autoSaveGlossary", autoSaveGlossaryCheck.checked, zotero);
  });

  let cachedGlossaryEntries: GlossaryEntry[] = [];

  const renderGlossaryList = () => {
    const keyword = (glossarySearchInput?.value ?? "").trim().toLowerCase();
    let category = categoryFilter?.value || "";
    if (categoryFilter) {
      const choices = new Set(cachedGlossaryEntries.flatMap(e => e.category ? [e.category] : []));
      categoryFilter.textContent = "";
      for (const name of ["", ...[...choices].sort((a, b) => a.localeCompare(b))]) {
        const option = createOption();
        option.textContent = name || "全部分类";
        option.value = name;
        categoryFilter.appendChild(option);
      }
      if (!choices.has(category)) category = "";
      categoryFilter.value = category;
    }
    const filtered = cachedGlossaryEntries.filter(entry =>
      (!category || entry.category === category) &&
      (!keyword || [entry.term, entry.definition, entry.sourceTitle, entry.example, entry.category, entry.note]
        .some(value => value?.toLowerCase().includes(keyword))),
    );
    if (glossarySummaryEl) {
      glossarySummaryEl.textContent = keyword || category
        ? `共 ${cachedGlossaryEntries.length} 条专业术语，当前筛选显示 ${filtered.length} 条。`
        : `当前共收录 ${cachedGlossaryEntries.length} 条专业术语。`;
    }

    if (!glossaryListEl) return;
    glossaryListEl.textContent = "";

    if (filtered.length === 0) {
      const empty = createHtml("div");
      empty.className = "momo-glossary-empty";
      empty.textContent = cachedGlossaryEntries.length === 0
        ? "暂无术语。选中单词或短语，点击「+ 存术语本」即可收藏。"
        : "没有匹配筛选条件的术语。";
      glossaryListEl.appendChild(empty);
      return;
    }

    for (const entry of filtered) {
      const card = createHtml("div");
      card.className = "momo-glossary-item";

      const head = createHtml("div");
      head.className = "momo-glossary-item-head";

      const left = createHtml("div");
      const termSpan = createHtml("span");
      termSpan.className = "momo-glossary-term";
      termSpan.textContent = entry.term;
      left.appendChild(termSpan);

      if (entry.phonetic) {
        const meta = createHtml("span");
        meta.className = "momo-glossary-meta";
        meta.textContent = entry.phonetic;
        left.appendChild(meta);
      }

      if (entry.category) {
        const badge = createHtml("span");
        badge.className = "momo-glossary-category";
        badge.textContent = entry.category;
        left.appendChild(badge);
      }
      const editBtn = createHtml("button");
      editBtn.type = "button";
      editBtn.className = "momo-pref-btn momo-glossary-edit";
      editBtn.textContent = "编辑";
      const delBtn = createHtml("button");
      delBtn.type = "button";
      delBtn.className = "momo-pref-btn momo-glossary-del";
      delBtn.textContent = "删除";
      delBtn.addEventListener("click", async () => {
        const { glossary } = getRuntimeServices(zotero);
        if (!glossary) return;
        delBtn.disabled = true;
        try {
          await glossary.remove(entry.key);
          cachedGlossaryEntries = await glossary.list();
          renderGlossaryList();
          setStatus(glossaryStatusBanner, `已移除术语「${entry.term}」。`, "info");
        } catch (err) {
          setStatus(glossaryStatusBanner, err instanceof Error ? err.message : String(err), "error");
          delBtn.disabled = false;
        }
      });

      head.appendChild(left);
      head.appendChild(editBtn);
      head.appendChild(delBtn);
      card.appendChild(head);

      const defEl = createHtml("div");
      defEl.className = "momo-glossary-def";
      defEl.textContent = entry.definition || "（暂无释义）";
      card.appendChild(defEl);

      if (entry.example || entry.sourceTitle) {
        const sub = createHtml("div");
        sub.className = "momo-glossary-sub";
        const parts: string[] = [];
        if (entry.example) parts.push(`例句：${entry.example}`);
        if (entry.sourceTitle) parts.push(`来源：《${entry.sourceTitle}》`);
        sub.textContent = parts.join(" · ");
        card.appendChild(sub);
      }

      if (entry.note) {
        const notes = createHtml("div");
        notes.className = "momo-glossary-note";
        notes.textContent = "备注：" + entry.note;
        card.appendChild(notes);
      }

      editBtn.addEventListener("click", () => {
        editBtn.disabled = delBtn.disabled = true;
        const editor = createHtml("div");
        editor.className = "momo-glossary-editor";
        const field = (label: string, key: "definition" | "category" | "note") => {
          const wrapper = createHtml("label");
          wrapper.textContent = label;
          const input = createHtml(key === "category" ? "input" : "textarea");
          input.className = "momo-pref-input momo-edit-" + key;
          input.value = entry[key] || "";
          wrapper.appendChild(input);
          editor.appendChild(wrapper);
          return input;
        };
        const definition = field("中文释义", "definition");
        const category = field("分类", "category");
        const note = field("个人备注", "note");
        const controls = createHtml("div");
        controls.className = "momo-pref-control-group";
        const save = createHtml("button");
        save.type = "button";
        save.className = "momo-pref-btn momo-pref-btn-primary momo-edit-save";
        save.textContent = "保存修改";
        const cancel = createHtml("button");
        cancel.type = "button";
        cancel.className = "momo-pref-btn";
        cancel.textContent = "取消";
        cancel.addEventListener("click", () => {
          editor.remove();
          editBtn.disabled = delBtn.disabled = false;
        });
        save.addEventListener("click", async () => {
          const { glossary } = getRuntimeServices(zotero);
          if (!glossary) return;
          save.disabled = cancel.disabled = true;
          try {
            await glossary.edit(entry.key, {
              definition: definition.value, category: category.value, note: note.value,
            });
            cachedGlossaryEntries = await glossary.list();
            renderGlossaryList();
            setStatus(glossaryStatusBanner, "已更新「" + entry.term + "」。", "success");
          } catch (err) {
            setStatus(glossaryStatusBanner, err instanceof Error ? err.message : String(err), "error");
            save.disabled = cancel.disabled = false;
          }
        });
        controls.appendChild(save);
        controls.appendChild(cancel);
        editor.appendChild(controls);
        card.appendChild(editor);
        definition.focus?.();
      });
      glossaryListEl.appendChild(card);
    }
  };

  const loadGlossary = async () => {
    const { glossary } = getRuntimeServices(zotero);
    if (!glossary) {
      if (glossarySummaryEl) glossarySummaryEl.textContent = "本地术语本服务尚未就绪。";
      return;
    }
    const path = glossary.getStoragePath();
    if (glossaryPathEl && glossary.temporary) {
      glossaryPathEl.textContent = "当前仅临时保存在内存，退出前请备份 JSON 文件。";
      glossaryPathEl.hidden = false;
      glossaryPathEl.className = "momo-pref-status is-error";
    } else if (glossaryPathEl && path) {
      glossaryPathEl.textContent = `本地存储路径：${path}`;
      glossaryPathEl.hidden = false;
    }
    try {
      cachedGlossaryEntries = await glossary.list();
      renderGlossaryList();
      if (glossaryStatusBanner) glossaryStatusBanner.hidden = true;
    } catch (err) {
      if (glossarySummaryEl) glossarySummaryEl.textContent = "术语本读取失败，已保护原文件。";
      setStatus(glossaryStatusBanner, err instanceof Error ? err.message : String(err), "error");
    }
  };

  categoryFilter?.addEventListener("change", renderGlossaryList);
  glossarySearchInput?.addEventListener("input", () => {
    renderGlossaryList();
  });

  glossaryRefreshBtn?.addEventListener("click", () => {
    void loadGlossary();
  });

  const bindExportButton = (
    btn: HTMLButtonElement | null,
    format: GlossaryExportFormat | "backup",
    label: string,
  ) => {
    btn?.addEventListener("click", async () => {
      const { glossary } = getRuntimeServices(zotero);
      if (!glossary) {
        setStatus(glossaryStatusBanner, "本地术语本服务尚未就绪。", "error");
        return;
      }
      btn.disabled = true;
      try {
        const entries = await glossary.list();
        if (entries.length === 0) {
          setStatus(glossaryStatusBanner, "术语本为空，暂无可导出的词条。", "info");
          return;
        }
        const res = await exportGlossaryFile(win, zotero, format, entries);
        if (res.saved) {
          setStatus(
            glossaryStatusBanner,
            `已导出 ${entries.length} 条术语为 ${label}：${res.path}`,
            "success",
          );
        }
      } catch (err) {
        setStatus(glossaryStatusBanner, err instanceof Error ? err.message : String(err), "error");
      } finally {
        btn.disabled = false;
      }
    });
  };

  bindExportButton(exportMdBtn, "markdown", "Markdown");
  bindExportButton(exportAnkiBtn, "anki_tsv", "Anki TSV");
  bindExportButton(exportCsvBtn, "csv", "CSV");

  bindExportButton(backupBtn, "backup", "JSON 备份");
  restoreBtn?.addEventListener("click", async () => {
    const { glossary } = getRuntimeServices(zotero);
    if (!glossary) return;
    restoreBtn.disabled = true;
    try {
      const raw = await pickBackup(win);
      if (raw === null) return;
      const count = parseGlossary(raw).length;
      if (!win.confirm(`合并备份中的 ${count} 条术语？同名词条会保留现有内容。`)) return;
      const { added, skipped } = await glossary.importBackup(raw);
      cachedGlossaryEntries = await glossary.list();
      renderGlossaryList();
      setStatus(glossaryStatusBanner, `已导入 ${added} 条术语，跳过 ${skipped} 条重复记录。`, "success");
    } catch (err) {
      setStatus(glossaryStatusBanner, err instanceof Error ? err.message : String(err), "error");
    } finally {
      restoreBtn.disabled = false;
    }
  });

  glossaryClearBtn?.addEventListener("click", async () => {
    const { glossary } = getRuntimeServices(zotero);
    if (!glossary) return;
    const expectedCount = cachedGlossaryEntries.length;
    if (expectedCount === 0) {
      setStatus(glossaryStatusBanner, "术语本已经是空的。", "info");
      return;
    }
    if (!win.confirm(`确定清空全部 ${expectedCount} 条本地专业术语吗？这会移除所有分类中的词条。`)) {
      return;
    }
    glossaryClearBtn.disabled = true;
    try {
      await glossary.clear(expectedCount);
      cachedGlossaryEntries = [];
      renderGlossaryList();
      setStatus(glossaryStatusBanner, "已清空本地专业术语本。", "success");
    } catch (err) {
      setStatus(glossaryStatusBanner, err instanceof Error ? err.message : String(err), "error");
    } finally {
      glossaryClearBtn.disabled = false;
    }
  });

  void loadGlossary();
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
