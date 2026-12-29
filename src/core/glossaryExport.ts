import type { GlossaryEntry, GlossaryExportFormat, TranslationResult } from "./types";

function formatLocalDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function entryDateKey(isoOrDate: string): string {
  const parsed = new Date(isoOrDate);
  if (!Number.isNaN(parsed.getTime())) {
    return formatLocalDate(parsed);
  }
  const match = isoOrDate.match(/^\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : "未知日期";
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeTsvInline(text: string): string {
  return text.replace(/\t/g, " ").replace(/\r?\n/g, " ").trim();
}

function escapeCsvCell(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

function escapeMarkdownCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>").trim();
}

/**
 * Format a compact single-line Chinese/English definition string from a TranslationResult.
 */
export function formatDefinitionFromTranslation(result: TranslationResult | null): string {
  if (!result) return "";
  if (result.meanings.length > 0) {
    return result.meanings
      .map((m) => (m.partOfSpeech ? `${m.partOfSpeech} ${m.definition}` : m.definition).trim())
      .filter(Boolean)
      .join("；");
  }
  if (result.translatedText) {
    return result.translatedText.replace(/\r?\n+/g, " ").trim();
  }
  return "";
}

/**
 * Export glossary entries as Anki 2.1.54+ compatible HTML TSV with headers.
 */
export function formatGlossaryForAnkiTsv(entries: GlossaryEntry[]): string {
  const lines = [
    "#separator:tab",
    "#html:true",
    "#tags column:3",
  ];

  for (const entry of entries) {
    const front = escapeHtml(sanitizeTsvInline(entry.term));
    const backParts: string[] = [];
    if (entry.phonetic?.trim()) {
      backParts.push(`<i>${escapeHtml(sanitizeTsvInline(entry.phonetic))}</i>`);
    }
    if (entry.definition.trim()) {
      backParts.push(escapeHtml(sanitizeTsvInline(entry.definition)));
    }
    if (entry.example?.trim()) {
      backParts.push(`例句：${escapeHtml(sanitizeTsvInline(entry.example))}`);
    }
    if (entry.sourceTitle?.trim()) {
      backParts.push(`来源：《${escapeHtml(sanitizeTsvInline(entry.sourceTitle))}》`);
    }
    if (entry.category) backParts.push("分类：" + escapeHtml(sanitizeTsvInline(entry.category)));
    if (entry.note) backParts.push("备注：" + escapeHtml(sanitizeTsvInline(entry.note)));
    const back = backParts.join("<br>");
    lines.push(`${front}\t${back}\tzotero-glossary`);
  }

  return lines.join("\n") + "\n";
}

/**
 * Export glossary entries as UTF-8 BOM RFC-4180 CSV (Excel/WPS friendly).
 */
export function formatGlossaryForCsv(entries: GlossaryEntry[]): string {
  const includeDetails = entries.some(e => e.category || e.note);
  const rows = ["Term,Phonetic,Definition,Example,Source,AddedDate" + (includeDetails ? ",Category,Note" : "")];

  for (const entry of entries) {
    const cols = [
      entry.term,
      entry.phonetic ?? "",
      entry.definition,
      entry.example ?? "",
      entry.sourceTitle ?? "",
      entryDateKey(entry.createdAt),
    ];
    if (includeDetails) cols.push(entry.category ?? "", entry.note ?? "");
    rows.push(cols.map(escapeCsvCell).join(","));
  }

  return "\uFEFF" + rows.join("\r\n") + "\r\n";
}

/**
 * Export glossary entries as Obsidian-ready Markdown grouped by date (newest first).
 */
export function formatGlossaryForMarkdown(
  entries: GlossaryEntry[],
  now: Date = new Date(),
): string {
  const updatedDate = formatLocalDate(now);
  const lines: string[] = [
    "---",
    "title: Zotero 专业术语本",
    `updated: ${updatedDate}`,
    `count: ${entries.length}`,
    "tags: [zotero-glossary]",
    "---",
    "",
    "# Zotero 专业术语本",
    "",
  ];

  if (entries.length === 0) {
    lines.push("暂无收录的专业术语。");
    lines.push("");
    return lines.join("\n");
  }

  const groups = new Map<string, GlossaryEntry[]>();
  for (const entry of entries) {
    const dateKey = entryDateKey(entry.createdAt);
    const list = groups.get(dateKey);
    if (list) {
      list.push(entry);
    } else {
      groups.set(dateKey, [entry]);
    }
  }

  const sortedDates = Array.from(groups.keys()).sort((a, b) => b.localeCompare(a));
  for (const dateKey of sortedDates) {
    lines.push(`## ${dateKey}`);
    lines.push("");
    lines.push("| 术语 | 音标 | 释义 | 例句、来源与备注 |");
    lines.push("| --- | --- | --- | --- |");

    for (const entry of groups.get(dateKey)!) {
      const termCell = escapeMarkdownCell(entry.term);
      const phoneticCell = entry.phonetic ? escapeMarkdownCell(entry.phonetic) : "";
      const defCell = escapeMarkdownCell(entry.definition);
      const extraParts: string[] = [];
      if (entry.example?.trim()) {
        extraParts.push(escapeMarkdownCell(entry.example));
      }
      if (entry.sourceTitle?.trim()) {
        extraParts.push(`来源：《${escapeMarkdownCell(entry.sourceTitle)}》`);
      }
      if (entry.category) extraParts.push("分类：" + escapeMarkdownCell(entry.category));
      if (entry.note) extraParts.push("备注：" + escapeMarkdownCell(entry.note));
      lines.push(`| ${termCell} | ${phoneticCell} | ${defCell} | ${extraParts.join("<br>")} |`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

/**
 * Return suggested filename and dialog filter metadata for each export format.
 */
export function getExportFileMeta(
  format: GlossaryExportFormat,
  now: Date = new Date(),
): { filename: string; filterLabel: string; filterPattern: string } {
  const dateStr = formatLocalDate(now);
  switch (format) {
    case "anki_tsv":
      return {
        filename: `zotero-glossary-anki-${dateStr}.tsv`,
        filterLabel: "Anki TSV (*.tsv)",
        filterPattern: "*.tsv",
      };
    case "csv":
      return {
        filename: `zotero-glossary-${dateStr}.csv`,
        filterLabel: "CSV 表格 (*.csv)",
        filterPattern: "*.csv",
      };
    case "markdown":
    default:
      return {
        filename: `zotero-glossary-${dateStr}.md`,
        filterLabel: "Markdown (*.md)",
        filterPattern: "*.md",
      };
  }
}
