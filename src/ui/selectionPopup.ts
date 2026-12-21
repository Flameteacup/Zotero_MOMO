import { classifySelection } from "../core/lemmatizer";
import type {
  ReaderPopupEvent,
  ResolvedWord,
  TranslationResult,
  WordSyncState,
  ZoteroLike,
} from "../core/types";
import type { MaiMemoManager } from "../services/maimemo";
import type { TranslatorService } from "../services/translator";
import { getConfig } from "../utils/prefs";

const STYLE_ID = "momo-translate-popup-style";

const POPUP_CSS = `
.momo-popup-card {
  width: 100%;
  max-width: 100%;
  min-width: 0;
  padding: 2px 1px 0;
  white-space: normal;
  overflow-wrap: anywhere;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 12px;
  line-height: 1.48;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 5px;
  user-select: text;
}
.momo-popup-card [hidden],
.momo-popup-phonetic:empty {
  display: none !important;
}
.momo-popup-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 4px 6px;
}
.momo-popup-word {
  font-size: 14px;
  font-weight: 700;
  word-break: break-word;
}
.momo-popup-phonetic {
  font-size: 11px;
}
.momo-popup-lemma:not([hidden]) {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 5px;
  border: 1px solid rgba(5, 150, 105, 0.35);
  background: rgba(16, 185, 129, 0.1);
  color: #047857;
  width: fit-content;
  max-width: 100%;
  box-sizing: border-box;
  white-space: normal;
  overflow-wrap: anywhere;
}
.momo-popup-lemma.is-clickable {
  cursor: pointer;
}
.momo-popup-lemma.is-clickable:hover {
  background: rgba(16, 185, 129, 0.18);
}
.momo-popup-action {
  flex-shrink: 0;
  padding: 3px 8px;
  border-radius: 6px;
  border: 1px solid #cbd5e1;
  background: #f8fafc;
  color: #334155;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  line-height: 1.4;
}
.momo-popup-action:disabled {
  cursor: default;
  opacity: 0.78;
}
.momo-popup-action.is-primary {
  background: #059669;
  border-color: #047857;
  color: #ffffff;
}
.momo-popup-action.is-primary:hover:not(:disabled) {
  background: #047857;
}
.momo-popup-action.is-done {
  background: rgba(16, 185, 129, 0.14);
  border-color: rgba(16, 185, 129, 0.4);
  color: #047857;
}
.momo-popup-action.is-warn {
  background: rgba(245, 158, 11, 0.14);
  border-color: rgba(245, 158, 11, 0.45);
  color: #b45309;
}
.momo-popup-action.is-error {
  background: rgba(239, 68, 68, 0.12);
  border-color: rgba(239, 68, 68, 0.4);
  color: #b91c1c;
}
.momo-popup-body {
  display: flex;
  flex-direction: column;
  gap: 3px;
  max-height: 180px;
  overflow-y: auto;
  word-break: break-word;
}
.momo-popup-meaning {
  display: flex;
  gap: 5px;
  align-items: baseline;
}
.momo-popup-pos {
  font-style: italic;
  font-weight: 600;
  color: #059669;
  font-size: 11px;
  flex-shrink: 0;
}
.momo-popup-trans-text {
  white-space: pre-wrap;
}
.momo-popup-example {
  margin-top: 2px;
  padding-top: 4px;
  border-top: 1px dashed rgba(100, 116, 139, 0.25);
  font-size: 11px;
}
.momo-popup-muted {
  font-size: 11.5px;
}
.momo-popup-err {
  color: #b91c1c;
  font-size: 11.5px;
}
.momo-popup-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 2px 6px;
  padding-top: 4px;
  border-top: 1px solid rgba(100, 116, 139, 0.16);
  font-size: 10.5px;
}
.momo-popup-footer-right {
  display: flex;
  align-items: center;
  gap: 6px;
}
.momo-popup-link {
  background: none;
  border: none;
  padding: 0;
  color: #059669;
  font-size: 10.5px;
  cursor: pointer;
  text-decoration: underline;
}

.momo-popup-card,
.momo-popup-word,
.momo-popup-trans-text,
.momo-popup-example {
  color: var(--fill-primary, inherit);
}
.momo-popup-phonetic,
.momo-popup-muted,
.momo-popup-footer {
  color: var(--fill-secondary, inherit);
}
[data-color-scheme="dark"] .momo-popup-action:not(.is-primary):not(.is-done):not(.is-warn):not(.is-error) {
  background: rgba(148, 163, 184, 0.16);
  border-color: rgba(148, 163, 184, 0.35);
  color: var(--fill-primary, #e2e8f0);
}
[data-color-scheme="dark"] .momo-popup-action.is-done,
[data-color-scheme="dark"] .momo-popup-lemma,
[data-color-scheme="dark"] .momo-popup-pos,
[data-color-scheme="dark"] .momo-popup-link {
  color: #6ee7b7;
}
[data-color-scheme="dark"] .momo-popup-action.is-warn {
  color: #fcd34d;
}
[data-color-scheme="dark"] .momo-popup-action.is-error,
[data-color-scheme="dark"] .momo-popup-err {
  color: #fca5a5;
}
`;

export interface SelectionPopupDeps {
  zotero: ZoteroLike;
  pluginID: string;
  manager: MaiMemoManager;
  translator: TranslatorService;
  openPreferences: () => void;
}

export class SelectionPopupController {
  private readonly deps: SelectionPopupDeps;
  private readonly pendingChecks = new Set<Promise<void>>();
  private registered = false;
  private readonly boundHandler: (event: ReaderPopupEvent) => void;

  constructor(deps: SelectionPopupDeps) {
    this.deps = deps;
    this.boundHandler = (event) => this.handlePopup(event);
  }

  register(): void {
    if (this.registered) return;
    this.deps.zotero.Reader.registerEventListener(
      "renderTextSelectionPopup",
      this.boundHandler,
      this.deps.pluginID,
    );
    this.registered = true;
  }

  async unregister(): Promise<void> {
    if (!this.registered) return;
    try {
      this.deps.zotero.Reader.unregisterEventListener(
        "renderTextSelectionPopup",
        this.boundHandler,
        this.deps.pluginID,
      );
    } catch {
      // Ignore if reader already tore down listeners
    }
    this.registered = false;
    await Promise.allSettled(this.pendingChecks);
  }

  private ensureStyles(doc: Document): void {
    const existing = doc.getElementById(STYLE_ID);
    if (existing) {
      if (existing.textContent !== POPUP_CSS) existing.textContent = POPUP_CSS;
      return;
    }
    const style = doc.createElement("style");
    style.id = STYLE_ID;
    style.textContent = POPUP_CSS;
    const target = doc.head || doc.documentElement;
    target?.appendChild(style);
  }

  private handlePopup(event: ReaderPopupEvent): void {
    const doc = event.doc;
    if (!doc) return;

    const rawText = String(event.params?.annotation?.text ?? event.params?.text ?? "").trim();
    if (!rawText) return;

    const selection = classifySelection(rawText);
    if (selection.kind === "empty") return;

    const config = getConfig(this.deps.zotero);
    if (config.translateMode === "word_only" && selection.kind === "sentence") {
      return;
    }

    this.ensureStyles(doc);

    // Build card strictly using event.doc.createElement (never global document)
    const card = doc.createElement("div");
    card.className = "momo-popup-card";

    // Header
    const header = doc.createElement("div");
    header.className = "momo-popup-header";

    const wordEl = doc.createElement("span");
    wordEl.className = "momo-popup-word";
    wordEl.textContent =
      selection.kind === "sentence" && selection.cleaned.length > 56
        ? `${selection.cleaned.slice(0, 56)}…`
        : selection.cleaned;

    const phoneticEl = doc.createElement("span");
    phoneticEl.className = "momo-popup-phonetic";

    const lemmaBadge = doc.createElement("button");
    lemmaBadge.type = "button";
    lemmaBadge.className = "momo-popup-lemma";
    lemmaBadge.hidden = true;

    const actionBtn = doc.createElement("button");
    actionBtn.type = "button";
    actionBtn.className = "momo-popup-action";
    actionBtn.disabled = true;

    header.appendChild(wordEl);
    if (selection.kind === "word" || selection.kind === "phrase") {
      header.appendChild(actionBtn);
    }

    // Body
    const body = doc.createElement("div");
    body.className = "momo-popup-body";
    const loadingEl = doc.createElement("div");
    loadingEl.className = "momo-popup-muted";
    loadingEl.textContent = "翻译查询中...";
    body.appendChild(loadingEl);

    // Footer
    const footer = doc.createElement("div");
    footer.className = "momo-popup-footer";

    const footerLeft = doc.createElement("span");
    footerLeft.textContent = config.notepadTitle
      ? `词本：${config.notepadTitle}`
      : "未选择目标云词本";

    const footerRight = doc.createElement("div");
    footerRight.className = "momo-popup-footer-right";

    const engineEl = doc.createElement("span");
    const retryBtn = doc.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "momo-popup-link";
    retryBtn.textContent = "重试";
    retryBtn.hidden = true;

    footerRight.appendChild(engineEl);
    footerRight.appendChild(retryBtn);
    footer.appendChild(footerLeft);
    footer.appendChild(footerRight);

    card.appendChild(header);
    card.appendChild(phoneticEl);
    card.appendChild(lemmaBadge);
    card.appendChild(body);
    card.appendChild(footer);
    event.append(card);

    // State for interactive word toggle (lemma vs original) and add button
    let resolved: ResolvedWord | null = null;
    let useOriginalForm = false;
    let syncState: WordSyncState = "idle";
    let syncErrorMessage = "";

    const getActiveWord = (): string => {
      if (!resolved?.eligible) return "";
      if (useOriginalForm && resolved.originalInVocab) {
        return resolved.original;
      }
      return resolved.targetWord;
    };

    const renderActionButton = () => {
      lemmaBadge.disabled = !resolved?.originalInVocab || syncState === "checking" || syncState === "adding";
      actionBtn.title = "";
      actionBtn.className = "momo-popup-action";
      switch (syncState) {
        case "unconfigured":
          actionBtn.textContent = "去配置墨墨";
          actionBtn.disabled = false;
          actionBtn.classList.add("is-warn");
          break;
        case "checking":
          actionBtn.textContent = "检测墨墨中...";
          actionBtn.disabled = true;
          break;
        case "not_in_vocab":
          actionBtn.textContent = "词库未收录";
          actionBtn.disabled = true;
          break;
        case "already_in_notepad":
          actionBtn.textContent = "✓ 已在生词本";
          actionBtn.disabled = true;
          actionBtn.classList.add("is-done");
          break;
        case "ready":
          actionBtn.textContent = "+ 加入墨墨";
          actionBtn.disabled = false;
          actionBtn.classList.add("is-primary");
          break;
        case "adding":
          actionBtn.textContent = "写入中...";
          actionBtn.disabled = true;
          break;
        case "added":
          actionBtn.textContent = "✓ 已加入墨墨";
          actionBtn.disabled = true;
          actionBtn.classList.add("is-done");
          break;
        case "auto_added":
          actionBtn.textContent = "✓ 已自动加入";
          actionBtn.disabled = true;
          actionBtn.classList.add("is-done");
          break;
        case "check_error":
        case "error":
          actionBtn.textContent = syncState === "check_error" ? "重新检测" : "重试写入";
          actionBtn.title = syncErrorMessage;
          actionBtn.disabled = false;
          actionBtn.classList.add("is-error");
          break;
        default:
          actionBtn.textContent = "";
          actionBtn.disabled = true;
      }
    };

    const renderLemmaBadge = () => {
      if (!resolved || !resolved.eligible || !resolved.isLemmatized) {
        lemmaBadge.hidden = true;
        return;
      }
      lemmaBadge.hidden = false;
      const active = getActiveWord();
      if (resolved.originalInVocab) {
        lemmaBadge.classList.add("is-clickable");
        lemmaBadge.disabled = false;
        if (useOriginalForm) {
          lemmaBadge.textContent = `当前写入原文: ${active} (点击切回原形 ${resolved.targetWord})`;
        } else {
          lemmaBadge.textContent = `原形: ${resolved.targetWord} ← ${resolved.original} (点击切换)`;
        }
      } else {
        lemmaBadge.classList.remove("is-clickable");
        lemmaBadge.disabled = true;
        lemmaBadge.textContent = `原形: ${resolved.targetWord} ← ${resolved.original}`;
      }
    };

    const performAddWord = async (isAuto: boolean) => {
      const targetWord = getActiveWord();
      if (!targetWord) return;
      syncState = "adding";
      syncErrorMessage = "";
      renderActionButton();
      try {
        const res = await this.deps.manager.addWordToNotepad(
          config.maimemoToken,
          config.notepadId,
          targetWord,
          config.appendMode,
          undefined,
          { batchDelayMs: isAuto ? 1500 : 150 },
        );
        if (res.alreadyExisted) {
          syncState = "already_in_notepad";
        } else {
          syncState = isAuto ? "auto_added" : "added";
        }
        renderActionButton();
        footerLeft.textContent = config.notepadTitle
          ? `词本：${config.notepadTitle} (${res.totalWords} 词)`
          : `已同步 (${res.totalWords} 词)`;
      } catch (err) {
        syncState = "error";
        syncErrorMessage = err instanceof Error ? err.message : String(err);
        renderActionButton();
        footerLeft.textContent = syncErrorMessage;
      }
    };

    lemmaBadge.addEventListener("click", () => {
      if (!this.registered || lemmaBadge.disabled || !resolved?.originalInVocab) return;
      useOriginalForm = !useOriginalForm;
      renderLemmaBadge();
      checkWord(false);
    });

    actionBtn.addEventListener("click", () => {
      if (!this.registered) return;
      if (syncState === "unconfigured") {
        this.deps.openPreferences();
      } else if (syncState === "check_error") {
        checkWord(config.autoAdd && !useOriginalForm);
      } else if (syncState === "ready" || syncState === "error") {
        void performAddWord(false);
      }
    });

    const renderTranslationSuccess = (result: TranslationResult) => {
      body.textContent = "";
      retryBtn.hidden = true;
      engineEl.textContent = result.engine;
      if (result.phonetic) {
        phoneticEl.textContent = result.phonetic;
      }

      if (result.meanings.length > 0) {
        for (const m of result.meanings) {
          const row = doc.createElement("div");
          row.className = "momo-popup-meaning";
          if (m.partOfSpeech) {
            const pos = doc.createElement("span");
            pos.className = "momo-popup-pos";
            pos.textContent = m.partOfSpeech;
            row.appendChild(pos);
          }
          const def = doc.createElement("span");
          def.textContent = m.definition;
          row.appendChild(def);
          body.appendChild(row);
        }
      }

      if (result.translatedText) {
        const trans = doc.createElement("div");
        trans.className = "momo-popup-trans-text";
        trans.textContent = result.translatedText;
        body.appendChild(trans);
      }

      if (result.example) {
        const ex = doc.createElement("div");
        ex.className = "momo-popup-example";
        ex.textContent = result.example;
        body.appendChild(ex);
      }
    };

    const renderTranslationError = (err: unknown) => {
      body.textContent = "";
      const errEl = doc.createElement("div");
      errEl.className = "momo-popup-err";
      errEl.textContent = err instanceof Error ? err.message : String(err);
      body.appendChild(errEl);
      retryBtn.hidden = false;
    };

    const runTranslation = async () => {
      try {
        const res = await this.deps.translator.translate(selection.cleaned, selection.kind, config);
        renderTranslationSuccess(res);
      } catch (err) {
        renderTranslationError(err);
      }
    };

    retryBtn.addEventListener("click", () => {
      body.textContent = "";
      const reloadEl = doc.createElement("div");
      reloadEl.className = "momo-popup-muted";
      reloadEl.textContent = "正在重试...";
      body.appendChild(reloadEl);
      retryBtn.hidden = true;
      void runTranslation();
    });

    const runMaiMemoCheck = async (autoAdd: boolean) => {
      if (selection.kind !== "word" && selection.kind !== "phrase") return;
      if (!config.maimemoToken.trim() || !config.notepadId.trim()) {
        syncState = "unconfigured";
        renderActionButton();
        return;
      }

      syncState = "checking";
      footerLeft.textContent = config.notepadTitle ? `词本：${config.notepadTitle}` : config.notepadId;
      renderActionButton();
      try {
        resolved ??= await this.deps.manager.resolveWord(config.maimemoToken, selection, {
          enableLemmatize: config.enableLemmatize,
          verifyInVocab: config.verifyInVocab,
        });
        if (!resolved.eligible) {
          syncState = "not_in_vocab";
        } else {
          const exists = await this.deps.manager.isWordInNotepad(
            config.maimemoToken, config.notepadId, getActiveWord(),
          );
          if (!exists && autoAdd) {
            void performAddWord(true);
          } else {
            syncState = exists ? "already_in_notepad" : "ready";
          }
        }
      } catch (err) {
        syncState = "check_error";
        syncErrorMessage = err instanceof Error ? err.message : String(err);
        footerLeft.textContent = syncErrorMessage;
      }
      renderLemmaBadge();
      renderActionButton();
    };

    const checkWord = (autoAdd: boolean) => {
      const check = runMaiMemoCheck(autoAdd);
      if (autoAdd) this.pendingChecks.add(check);
      void check.catch((err) => this.deps.zotero.logError?.(err))
        .finally(() => this.pendingChecks.delete(check));
    };

    void runTranslation();
    checkWord(config.autoAdd);
  }
}
