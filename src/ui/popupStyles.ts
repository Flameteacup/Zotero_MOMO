export const POPUP_CSS = `
.momo-popup-card {
  --momo-accent: #086755;
  --momo-secondary: #5951ab;
  --momo-error: #ab332e;
  --momo-border: rgba(124,133,151,.30);
  width: min(var(--momo-width,290px), calc(100vw - 54px));
  max-width: 100%;
  min-width: 0;
  padding-top: 3px;
  color: var(--fill-primary, #20252b);
  font: var(--momo-font,13px)/1.5 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
  white-space: normal;
  overflow-wrap: anywhere;
  user-select: text;
  display: flex;
  flex-direction: column;
  gap: 6px;
  box-sizing: border-box;
}
.momo-popup-card.is-pinned {
  position: fixed;
  top: 52px;
  right: 16px;
  z-index: 2147483646;
  max-height: calc(100vh - 70px);
  overflow: auto;
  padding: 12px;
  background: var(--material-background,Canvas);
  border: 1px solid var(--momo-border);
  border-radius: 12px;
  box-shadow: 0 6px 26px rgba(0,0,0,.19);
}
.momo-popup-card [hidden], .momo-popup-card .momo-popup-status:empty,
.momo-popup-card .momo-popup-phonetic:empty { display: none !important; }
.momo-popup-card button, .momo-popup-card select {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: auto;
  height: auto;
  min-height: 23px;
  padding: 3px 6px;
  background: transparent;
  border: 1px solid var(--momo-border);
  border-radius: 6px;
  font: 500 .87em/1.35 system-ui, sans-serif;
  color: inherit;
  white-space: normal;
  cursor: pointer;
}
.momo-popup-card button:hover:not(:disabled), .momo-popup-card select:hover { background: rgba(125,133,149,.15); }
.momo-popup-card button:focus-visible, .momo-popup-card select:focus-visible {
  outline: 2px solid var(--momo-accent); outline-offset: 1px;
}
.momo-popup-card button:disabled { cursor: default; opacity: .78; }
.momo-popup-card button.is-primary { color: white; background: #087660; border-color: transparent; }
.momo-popup-card button.is-primary:hover:not(:disabled) { background: #065946; }
.momo-popup-card button.is-local { color: var(--momo-secondary); background: rgba(116,103,215,.09); }
.momo-popup-card button.is-done, .momo-popup-pos { color: var(--momo-accent); font-weight: 600; }
.momo-popup-card .is-error { color: var(--momo-error); }
.momo-popup-header, .momo-popup-actions, .momo-popup-footer, .momo-popup-line {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px;
}
.momo-popup-line button { padding: 1px 7px; min-height: 21px; }
.momo-popup-word {
  flex: 1 1 96px; font-size: 1.18em; font-weight: 700; line-height: 1.3;
  min-width: 0; max-height: 4em; overflow-y: auto;
}
.momo-popup-phonetic, .momo-popup-muted, .momo-popup-footer, .momo-popup-example {
  font-size: .89em; color: var(--fill-secondary, inherit);
}
.momo-popup-status { font-size: .9em; }
.momo-popup-card button.momo-popup-lemma, .momo-popup-card button.momo-popup-more {
  color: var(--momo-accent); border: none; padding: 1px 3px; text-align: left;
  min-height: 19px; align-self: flex-start;
}
.momo-popup-body { max-height: min(180px, 32vh); overflow-y: auto; white-space: pre-wrap; }
.momo-popup-example { border-top: 1px dashed var(--momo-border); margin-top: 5px; padding-top: 5px; }
.momo-popup-actions button { flex: 1; font-weight: 600; padding: 5px 4px; }
.momo-popup-footer { padding-top: 5px; border-top: 1px solid var(--momo-border); }
.momo-popup-footer .momo-popup-engine { flex: 1; min-width: 55px; }
.momo-popup-footer select { max-width: 105px; background: field; color: fieldtext; font-size: 1em; }
.momo-popup-footer button { font-size: 1em; }
[data-color-scheme="dark"] .momo-popup-card {
  --momo-accent: #71dec2; --momo-secondary: #b9baff; --momo-error: #ffaba5;
  color: var(--fill-primary, #eef2f6);
}
@media (prefers-color-scheme: dark) {
  :root:not([data-color-scheme="light"]) .momo-popup-card {
    --momo-accent: #71dec2; --momo-secondary: #b9baff; --momo-error: #ffaba5;
    color: var(--fill-primary, #eef2f6);
  }
}
`;
