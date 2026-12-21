import type { AppendMode } from "./types";

/**
 * Format a local date as a MaiMemo chapter header (`#YYYY-MM-DD`).
 */
export function formatDateHeader(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `#${y}-${m}-${d}`;
}

/**
 * Normalize a single token/word entry for deduplication comparison.
 */
export function normalizeNotepadEntry(entry: string): string {
  return entry.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Parse a MaiMemo cloud notepad `content` string (and optional `list` array)
 * into a lowercase Set of existing words/phrases.
 *
 * Rules:
 * - Lines starting with `#` are chapter headers and are skipped.
 * - Blank lines are skipped.
 * - Supports both one-word-per-line and comma/semicolon-separated manual edits.
 */
export function parseNotepadWords(content: string, list?: string[]): Set<string> {
  const words = new Set<string>();

  if (content) {
    const lines = content.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) {
        continue;
      }
      // Split by comma/semicolon if user manually pasted comma-delimited words
      const parts = /[,;，；]/.test(line) ? line.split(/[,;，；]/) : [line];
      for (const part of parts) {
        const normalized = normalizeNotepadEntry(part);
        if (normalized) {
          words.add(normalized);
        }
      }
    }
  }

  if (Array.isArray(list)) {
    for (const item of list) {
      if (typeof item === "string") {
        const normalized = normalizeNotepadEntry(item);
        if (normalized) {
          words.add(normalized);
        }
      }
    }
  }

  return words;
}

/**
 * Find the last `#...` section header in a notepad's content, if any.
 */
function findLastHeader(content: string): string | null {
  const lines = content.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const trimmed = lines[i].trim();
    if (trimmed.startsWith("#")) {
      return trimmed;
    }
  }
  return null;
}

/**
 * Append a word to MaiMemo notepad content idempotently.
 * - Returns `{ changed: false, content }` if the word is already present (case-insensitive).
 * - In `date_section` mode, reuses today's `#YYYY-MM-DD` header if it is already the active
 *   trailing section; otherwise creates a new `#YYYY-MM-DD` header before appending.
 * - In `flat` mode, appends directly to the end on a new line.
 */
export function appendWordToContent(
  content: string,
  word: string,
  mode: AppendMode = "date_section",
  date: Date = new Date(),
): { changed: boolean; content: string } {
  const cleanWord = word.trim().replace(/\s+/g, " ");
  if (!cleanWord) {
    return { changed: false, content };
  }

  const normalizedWord = normalizeNotepadEntry(cleanWord);
  const existing = parseNotepadWords(content);
  if (existing.has(normalizedWord)) {
    return { changed: false, content };
  }

  const trimmedEnd = (content || "").replace(/\r\n/g, "\n").trimEnd();

  if (mode === "date_section") {
    const todayHeader = formatDateHeader(date);
    if (!trimmedEnd) {
      return { changed: true, content: `${todayHeader}\n${cleanWord}` };
    }
    const lastHeader = findLastHeader(trimmedEnd);
    if (lastHeader === todayHeader) {
      return { changed: true, content: `${trimmedEnd}\n${cleanWord}` };
    }
    return { changed: true, content: `${trimmedEnd}\n\n${todayHeader}\n${cleanWord}` };
  }

  // flat mode
  if (!trimmedEnd) {
    return { changed: true, content: cleanWord };
  }
  return { changed: true, content: `${trimmedEnd}\n${cleanWord}` };
}
