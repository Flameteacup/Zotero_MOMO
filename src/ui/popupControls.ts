import type { PluginConfig } from "../core/types";

export function playPronunciation(
  doc: Document,
  text: string,
  accent: PluginConfig["speechAccent"],
  notify: (message: string, error?: boolean) => void,
) {
  const win = doc.defaultView;
  const unavailable = () => notify("无法发音，请检查系统英语语音包和语音服务。", true);
  try {
    if (!win?.speechSynthesis || !win.SpeechSynthesisUtterance) return unavailable();
    const synth = win.speechSynthesis;
    const utterance = new win.SpeechSynthesisUtterance(text);
    utterance.lang = accent;
    utterance.rate = 0.92;
    const voices = synth.getVoices();
    const exact = voices.find(v => v.lang.replace("_", "-").toLowerCase() === accent.toLowerCase());
    if (exact) utterance.voice = exact;
    utterance.onerror = event => {
      if (event.error !== "canceled" && event.error !== "interrupted") unavailable();
    };
    synth.speak(utterance);
  } catch {
    unavailable();
  }
}

const active = new WeakMap<Document, HTMLElement>();

/** Bind shortcuts to the current reader only. Unbind when Zotero replaces its selection popup. */
export function attachPopupControls(
  doc: Document,
  card: HTMLElement,
  pin: HTMLButtonElement,
  shortcuts: Record<string, HTMLButtonElement>,
  cleanups: Set<() => void>,
  config: PluginConfig,
) {
  const win = doc.defaultView;
  if (!win) return;
  card.style.setProperty("--momo-font", config.popupFontSize + "px");
  card.style.setProperty("--momo-width", config.popupWidth + "px");
  const parent = card.closest<HTMLElement>(".selection-popup");
  const previousWidth = parent?.style.maxWidth;
  const resize = () => {
    if (parent) parent.style.maxWidth = `min(${config.popupWidth + 18}px, calc(100vw - 32px))`;
  };
  const resetWidth = () => {
    if (parent && !parent.querySelector(".momo-popup-card")) parent.style.maxWidth = previousWidth || "";
  };
  resize();
  let pinned = false;
  active.set(doc, card);
  const focus = () => active.set(doc, card);
  const keydown = (event: KeyboardEvent) => {
    if (!card.isConnected || active.get(doc) !== card || event.repeat || event.isComposing ||
      !event.altKey || !event.shiftKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (target?.isContentEditable || target?.closest?.("textarea, input, select, [contenteditable=true]")) return;
    const button = shortcuts[event.code];
    if (!button || button.disabled || button.hidden || button.closest("[hidden]")) return;
    event.preventDefault();
    event.stopPropagation();
    button.click();
  };
  const documents = [doc];
  // In the PDF viewer the original text selection can keep focus inside a nested frame.
  try {
    const inner = (doc.activeElement as HTMLIFrameElement | null)?.contentDocument;
    if (inner) documents.push(inner);
  } catch { /* The reader may isolate embedded content. */ }
  const observer = new win.MutationObserver(() => {
    if (!card.isConnected) dispose();
  });
  const dispose = () => {
    observer.disconnect();
    cleanups.delete(dispose);
    if (active.get(doc) === card) active.delete(doc);
    for (const target of documents) target.removeEventListener("keydown", keydown, true);
    win.removeEventListener("pagehide", dispose);
    card.remove();
    resetWidth();
  };
  cleanups.add(dispose);
  win.addEventListener("pagehide", dispose, { once: true });
  for (const target of documents) target.addEventListener("keydown", keydown, true);
  observer.observe(doc.body, { childList: true, subtree: true });
  card.addEventListener("pointerdown", focus);
  card.addEventListener("focusin", focus);
  pin.addEventListener("click", () => {
    if (pinned) return dispose();
    doc.querySelector<HTMLButtonElement>(".momo-popup-card.is-pinned .momo-popup-pin")?.click();
    pinned = true;
    pin.textContent = "关闭";
    pin.title = "关闭固定卡片";
    card.classList.add("is-pinned");
    doc.body.appendChild(card);
    resetWidth();
    focus();
  });
}
