import { formatDefinitionFromTranslation } from "../core/glossaryExport";
import { classifySelection } from "../core/lemmatizer";
import type {
  ReaderPopupEvent,
  ResolvedWord,
  TranslationResult,
  WordSyncState,
  ZoteroLike,
} from "../core/types";
import type { GlossaryService } from "../services/glossary";
import type { MaiMemoManager } from "../services/maimemo";
import type { TranslatorService } from "../services/translator";
import { getConfig } from "../utils/prefs";
import { POPUP_CSS } from "./popupStyles";
import { attachPopupControls, playPronunciation } from "./popupControls";

const STYLE_ID = "momo-translate-popup-style";

function extractSourceTitle(zotero: ZoteroLike, reader: unknown): string | undefined {
  try {
    const itemID = (reader as { itemID?: number } | null | undefined)?.itemID;
    if (typeof itemID !== "number" || !zotero.Items?.get) return undefined;
    const item = zotero.Items.get(itemID);
    if (!item) return undefined;
    if (item.isAttachment?.() && typeof item.parentID === "number") {
      const parent = zotero.Items.get(item.parentID);
      const parentTitle = parent && parent.getField ? parent.getField("title") : "";
      if (typeof parentTitle === "string" && parentTitle.trim()) {
        return parentTitle.trim();
      }
    }
    const title = item.getField ? item.getField("title") : "";
    return typeof title === "string" && title.trim() ? title.trim() : undefined;
  } catch {
    return undefined;
  }
}

export interface SelectionPopupDeps {
  zotero: ZoteroLike;
  pluginID: string;
  manager: MaiMemoManager;
  translator: TranslatorService;
  glossary: GlossaryService;
  openPreferences: () => void;
}

export class SelectionPopupController {
  private readonly deps: SelectionPopupDeps;
  private readonly pendingChecks = new Set<Promise<void>>();
  private readonly disposeControls = new Set<() => void>();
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
    for (const dispose of this.disposeControls) dispose();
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

  private track(task: Promise<void>): void {
    this.pendingChecks.add(task);
    void task.catch(err => this.deps.zotero.logError?.(err))
      .finally(() => this.pendingChecks.delete(task));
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
    const { glossary, manager, zotero, translator } = this.deps;
    const localOnly = selection.kind === "term";
    const collectable = selection.kind !== "sentence";
    const sourceTitle = extractSourceTitle(zotero, event.reader);
    const el = <K extends keyof HTMLElementTagNameMap>(
      tag: K, className: string, parent: HTMLElement, text = "",
    ) => {
      const node = doc.createElement(tag);
      node.className = className;
      node.textContent = text;
      parent.appendChild(node);
      return node;
    };
    const button = (parent: HTMLElement, css: string, label: string, title = label) => {
      const node = el("button", css, parent, label);
      node.type = "button";
      node.title = title;
      return node;
    };
    const card = doc.createElement("div");
    card.className = "momo-popup-card";
    const header = el("div", "momo-popup-header", card);
    const text = selection.cleaned;
    el("span", "momo-popup-word", header, text.length > 90 ? text.slice(0, 90) + "…" : text).title = text;
    const pronounce = button(header, "momo-popup-play", "美音", "朗读英语 · Alt+Shift+P");
    const accent = button(header, "momo-popup-accent", "⇄", "切换本次美音或英音");
    pronounce.hidden = accent.hidden = !collectable;
    const pin = button(header, "momo-popup-pin", "固定", "将卡片固定在阅读器右上方");
    const phonetic = el("div", "momo-popup-phonetic", card);
    const body = el("div", "momo-popup-body", card);
    const more = button(card, "momo-popup-more", "展开更多释义和例句");
    more.hidden = true;
    const lemma = button(card, "momo-popup-lemma", "", "切换写入墨墨的词形");
    lemma.hidden = true;
    const actions = el("div", "momo-popup-actions", card);
    actions.hidden = !collectable;
    const cloud = button(actions, "momo-popup-action", "", "加入墨墨 · Alt+Shift+M");
    cloud.hidden = !collectable || localOnly;
    cloud.disabled = true;
    const local = button(actions, "momo-popup-local is-local", "检查术语本…", "本地收藏 · Alt+Shift+G");
    local.hidden = !collectable;
    local.disabled = true;
    const cloudStatus = el("div", "momo-popup-status", card);
    const localStatus = el("div", "momo-popup-status", card);
    const status = el("div", "momo-popup-status", card);
    for (const node of [cloudStatus, localStatus, status]) node.setAttribute("role", "status");
    const footer = el("div", "momo-popup-footer", card);
    const engine = el("select", "momo-popup-select", footer);
    engine.title = "仅切换本次翻译引擎";
    for (const [key, label] of [["free", "免费词典"], ["openai", "OpenAI 兼容"], ["deepl", "DeepL"]]) {
      const option = el("option", "", engine, label);
      option.value = key;
    }
    engine.value = config.translateEngine;
    const provider = el("span", "momo-popup-engine", footer);
    const retry = button(footer, "momo-popup-retry", "重试");
    retry.hidden = true;
    const copies = el("div", "momo-popup-line", card);
    el("span", "momo-popup-muted", copies, "复制");
    const copyText = button(copies, "momo-copy-text", "原文", "复制原文");
    const copyDef = button(copies, "momo-copy-def", "释义", "复制释义");
    const copyBoth = button(copies, "momo-copy-both", "双语", "复制双语 · Alt+Shift+C");
    const settings = button(footer, "momo-popup-settings", "设置");
    settings.addEventListener("click", this.deps.openPreferences);
    event.append(card);
    attachPopupControls(doc, card, pin, {
      KeyP: pronounce, KeyM: cloud, KeyG: local, KeyC: copyBoth,
    }, this.disposeControls, config);

    const message = (node: HTMLElement, value: string, error = false) => {
      node.textContent = value;
      node.className = error ? "momo-popup-status is-error" : "momo-popup-status";
    };
    const notify = (value: string, error = false) => message(status, value, error);
    const detail = (err: unknown) => err instanceof Error ? err.message : String(err);
    let voice = config.speechAccent;
    const updateVoice = () => { pronounce.textContent = voice === "en-GB" ? "英音" : "美音"; };
    updateVoice();
    pronounce.addEventListener("click", () => playPronunciation(doc, text, voice, notify));
    accent.addEventListener("click", () => {
      voice = voice === "en-US" ? "en-GB" : "en-US";
      updateVoice();
      pronounce.click();
    });

    let translation: TranslationResult | null = null;
    const copy = async (mode: "text" | "definition" | "both") => {
      const def = formatDefinitionFromTranslation(translation);
      const value = mode === "text" ? text : mode === "definition" ? def : text + "\n" + def;
      try {
        if (zotero.Utilities.Internal.copyTextToClipboard) {
          zotero.Utilities.Internal.copyTextToClipboard(value);
        } else {
          const clipboard = doc.defaultView?.navigator.clipboard;
          if (!clipboard) throw new Error("剪贴板不可用");
          await clipboard.writeText(value);
        }
        notify("已复制" + (mode === "text" ? "原文" : mode === "definition" ? "释义" : "双语内容"));
      } catch (err) {
        notify("复制失败，" + detail(err), true);
      }
    };
    copyText.addEventListener("click", () => void copy("text"));
    copyDef.addEventListener("click", () => void copy("definition"));
    copyBoth.addEventListener("click", () => void copy("both"));

    let expanded = config.popupExpanded;
    const renderTranslation = (result: TranslationResult) => {
      body.textContent = "";
      phonetic.textContent = result.phonetic || "";
      provider.textContent = result.engine;
      const meanings = expanded ? result.meanings : result.meanings.slice(0, 2);
      for (const meaning of meanings) {
        const row = el("div", "momo-popup-meaning", body);
        if (meaning.partOfSpeech) el("span", "momo-popup-pos", row, meaning.partOfSpeech + " ");
        el("span", "", row, meaning.definition);
      }
      if (result.translatedText) el("div", "momo-popup-translation", body, result.translatedText);
      if (expanded && result.example) el("div", "momo-popup-example", body, result.example);
      more.hidden = !result.example && result.meanings.length <= 2;
      more.textContent = expanded ? "收起" : "展开更多释义和例句";
      more.setAttribute("aria-expanded", String(expanded));
      copyDef.disabled = copyBoth.disabled = !formatDefinitionFromTranslation(result);
    };
    more.addEventListener("click", () => {
      expanded = !expanded;
      if (translation) renderTranslation(translation);
    });
    let requestID = 0;
    const translate = async () => {
      const id = ++requestID;
      translation = null;
      provider.textContent = phonetic.textContent = "";
      more.hidden = retry.hidden = true;
      copyDef.disabled = copyBoth.disabled = true;
      body.textContent = "查询中…";
      const translateEngine = engine.value === "openai" || engine.value === "deepl" ? engine.value : "free";
      try {
        const result = await translator.translate(text, selection.kind, { ...config, translateEngine });
        if (id === requestID) {
          translation = result;
          renderTranslation(result);
        }
        return result;
      } catch (err) {
        if (id === requestID) {
          body.textContent = "";
          el("div", "is-error", body, detail(err));
          retry.hidden = false;
        }
        return null;
      }
    };
    let lookup = translate();
    const reload = () => { lookup = translate(); };
    engine.addEventListener("change", reload);
    retry.addEventListener("click", reload);
    if (!collectable) return;
    if (config.autoSpeak) playPronunciation(doc, text, voice, notify);

    // Local collection remains usable regardless of cloud credentials or availability.
    const temporary = glossary.temporary ? "仅临时保存在内存，退出前请导出备份。" : "";
    const showLocal = (label: string, disabled: boolean, error = "") => {
      local.textContent = label;
      local.disabled = disabled;
      message(localStatus, error || temporary, !!(error || temporary));
    };
    const localReady = glossary.has(text).then(found => {
      showLocal(found ? "✓ 已在术语本" : "+ 存术语本", found);
      return !found;
    }).catch(err => {
      showLocal("重试保存", false, detail(err));
      return false;
    });
    const saveLocal = async (automatic: boolean) => {
      if (local.disabled) return;
      showLocal("保存中…", true);
      try {
        const tr = translation ?? await lookup;
        const saved = await glossary.upsert({
          term: text, phonetic: tr?.phonetic, definition: formatDefinitionFromTranslation(tr),
          example: tr?.example, engine: tr?.engine, sourceTitle,
        });
        showLocal(saved.alreadyExisted ? "✓ 已在术语本" : automatic ? "✓ 已自动存术语本" : "✓ 已存术语本", true);
        if (!tr) message(localStatus, "已保存词条，稍后可在设置中补充释义。" + temporary);
      } catch (err) {
        showLocal("重试保存", false, detail(err));
      }
    };
    local.addEventListener("click", () => {
      if (this.registered) this.track(saveLocal(false));
    });
    if (localOnly) return;

    let resolved: ResolvedWord | undefined;
    let original = false;
    let state: WordSyncState = "idle";
    const target = () => (original ? resolved?.original : resolved?.targetWord) ?? "";
    const setCloud = (next: WordSyncState, label: string, disabled: boolean, error = "") => {
      state = next;
      cloud.textContent = label;
      cloud.disabled = disabled;
      cloud.className = "momo-popup-action";
      if (error) cloud.classList.add("is-error");
      else if (next === "ready") cloud.classList.add("is-primary");
      else if (label.startsWith("✓")) cloud.classList.add("is-done");
      cloud.title = error || (config.notepadTitle || "墨墨") + " · " + label + " · Alt+Shift+M";
      message(cloudStatus, error, !!error);
      lemma.hidden = !resolved?.eligible || !resolved.isLemmatized;
      lemma.disabled = !resolved?.originalInVocab || next === "adding" || next === "checking";
      if (!lemma.hidden && resolved) {
        lemma.textContent = `写入${original ? "原文" : "原形"} · ${target()}${resolved.originalInVocab ? "  ⇄ 切换" : ""}`;
      }
    };
    const addWord = async (auto: boolean) => {
      if (!resolved?.eligible || !target()) return;
      setCloud("adding", "写入中…", true);
      try {
        const res = await manager.addWordToNotepad(config.maimemoToken, config.notepadId,
          target(), config.appendMode, undefined, { batchDelayMs: auto ? 1500 : 150 });
        if (res.alreadyExisted) setCloud("already_in_notepad", "✓ 已在生词本", true);
        else setCloud(auto ? "auto_added" : "added", auto ? "✓ 已自动加入" : "✓ 已加入墨墨", true);
        message(cloudStatus, (config.notepadTitle || "墨墨") + ` · ${res.totalWords} 词`);
      } catch (err) {
        setCloud("error", "重试写入", false, detail(err));
      }
    };
    const checkCloud = async (auto: boolean) => {
      if (!config.maimemoToken.trim() || !config.notepadId.trim()) {
        setCloud("unconfigured", "去配置墨墨", false);
        return;
      }
      setCloud("checking", "检测墨墨中…", true);
      try {
        resolved ??= await manager.resolveWord(config.maimemoToken, selection, config);
        if (!resolved.eligible) {
          setCloud("not_in_vocab", "墨墨未收录", true);
          if (config.autoSaveGlossary && await localReady) await saveLocal(true);
          return;
        }
        const exists = await manager.isWordInNotepad(config.maimemoToken, config.notepadId, target());
        if (exists) setCloud("already_in_notepad", "✓ 已在生词本", true);
        else if (auto) void addWord(true);
        else setCloud("ready", "+ 加入墨墨", false);
      } catch (err) {
        setCloud("check_error", "重新检测", false, detail(err));
      }
    };
    const check = (auto: boolean) => {
      const task = checkCloud(auto);
      if (auto || config.autoSaveGlossary) this.track(task);
    };
    lemma.addEventListener("click", () => {
      if (!this.registered || lemma.disabled || !resolved?.originalInVocab) return;
      original = !original;
      check(false);
    });
    cloud.addEventListener("click", () => {
      if (!this.registered || cloud.disabled) return;
      if (state === "unconfigured") this.deps.openPreferences();
      else if (state === "check_error") check(config.autoAdd && !original);
      else if (state === "ready" || state === "error") void addWord(false);
    });
    check(config.autoAdd);
  }
}
