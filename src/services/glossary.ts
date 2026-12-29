import { normalizeNotepadEntry } from "../core/notepadParser";
import type { GlossaryEntry, GlossaryUpsertInput, ZoteroLike } from "../core/types";

export const GLOSSARY_FILENAME = "momo-translate-glossary.json";

export interface GlossaryStorageAdapter {
  load(): Promise<string | null>;
  save(rawJson: string): Promise<void>;
  getPath?(): string | null;
  temporary?: boolean;
}

interface IOUtilsLike {
  exists(path: string): Promise<boolean>;
  readUTF8(path: string): Promise<string>;
  writeUTF8?(path: string, data: string, options: { tmpPath: string; flush: boolean }): Promise<void>;
}

interface PathUtilsLike {
  profileDir?: string;
  join(...segments: string[]): string;
}

export function createZoteroGlossaryStorage(zotero?: ZoteroLike): GlossaryStorageAdapter {
  const { IOUtils: io, PathUtils: paths } = globalThis as {
    IOUtils?: IOUtilsLike;
    PathUtils?: PathUtilsLike;
  };
  const dir = zotero?.DataDirectory?.dir || paths?.profileDir;
  if (!io || !paths || !dir) {
    let memory: string | null = null;
    return {
      temporary: true,
      async load() { return memory; },
      async save(data) { memory = data; },
    };
  }

  const path = paths.join(dir, GLOSSARY_FILENAME);
  const read = async () => (await io.exists(path)) ? io.readUTF8(path) : null;
  const write = async (target: string, data: string) => {
    if (!io.writeUTF8) throw new Error("当前环境不支持安全写入，未修改术语本。");
    await io.writeUTF8(target, data, { tmpPath: target + ".tmp", flush: true });
  };
  let previous: string | null | undefined;
  return {
    getPath: () => path,
    async load() {
      previous = await read();
      return previous;
    },
    async save(data) {
      if (previous === undefined || await read() !== previous) {
        throw new Error("磁盘上的术语本已变更，请重启 Zotero 后重试。");
      }
      // Keep the last readable file even if the next write is interrupted.
      if (previous !== null) await write(path + ".bak", previous);
      await write(path, data);
      previous = data;
    },
  };
}

function isValidEntry(value: unknown): value is GlossaryEntry {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const r = value as Record<string, unknown>;
  return typeof r.key === "string" && typeof r.term === "string" && !!r.term.trim() &&
    normalizeNotepadEntry(r.key) === normalizeNotepadEntry(r.term) &&
    typeof r.definition === "string" &&
    typeof r.createdAt === "string" && Number.isFinite(Date.parse(r.createdAt)) &&
    typeof r.updatedAt === "string" && Number.isFinite(Date.parse(r.updatedAt)) &&
    ["phonetic", "example", "engine", "sourceTitle", "category", "note"]
      .every(key => r[key] === undefined || typeof r[key] === "string");
}

type Entries = Map<string, GlossaryEntry>;

export function parseGlossary(raw: string): GlossaryEntry[] {
  const fail = () => new Error("术语本格式无效、内容损坏或版本不兼容。已停止写入并保留原文件。");
  let data;
  try {
    data = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw fail();
  }
  const entries: unknown = Array.isArray(data) ? data : data?.version === 1 ? data.entries : null;
  if (!Array.isArray(entries)) throw fail();
  const result: Entries = new Map();
  for (const entry of entries) {
    if (!isValidEntry(entry)) throw fail();
    const key = normalizeNotepadEntry(entry.term);
    if (result.has(key)) throw fail();
    result.set(key, { ...entry, key });
  }
  return [...result.values()];
}

export function serializeGlossary(entries: GlossaryEntry[]): string {
  return JSON.stringify({ version: 1, entries }, null, 2);
}

export class GlossaryService {
  private entries: Entries = new Map();
  private loadPromise?: Promise<void>;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(private readonly storage: GlossaryStorageAdapter) {}

  getStoragePath(): string | null {
    return this.storage.getPath?.() ?? null;
  }

  get temporary(): boolean {
    return this.storage.temporary === true;
  }

  private ensureLoaded(): Promise<void> {
    if (!this.loadPromise) {
      this.loadPromise = this.storage.load().then(raw => {
        const items = raw === null ? [] : parseGlossary(raw);
        this.entries = new Map(items.map(item => [item.key, item]));
      }).catch(err => {
        this.loadPromise = undefined;
        throw new Error("读取本地术语本失败。请检查文件或从备份恢复。" +
          (err instanceof Error ? err.message : String(err)));
      });
    }
    return this.loadPromise;
  }

  // Serialize the entire read/modify/save cycle. Uncommitted values are invisible
  // to readers and the next operation starts from the last successful snapshot.
  private change<T>(mutate: (draft: Entries) => T): Promise<T> {
    const result = this.writeChain.then(async () => {
      await this.ensureLoaded();
      const draft = new Map(this.entries);
      const value = mutate(draft);
      if (draft.size !== this.entries.size || [...draft].some(([key, item]) => this.entries.get(key) !== item)) {
        await this.storage.save(serializeGlossary([...draft.values()]));
        this.entries = draft;
      }
      return value;
    });
    this.writeChain = result.then(() => {}, () => {});
    return result;
  }

  flushPendingWrites(): Promise<void> {
    return this.writeChain;
  }

  async list(): Promise<GlossaryEntry[]> {
    await this.ensureLoaded();
    return [...this.entries.values()]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(entry => ({ ...entry }));
  }

  async count(): Promise<number> {
    await this.ensureLoaded();
    return this.entries.size;
  }

  async has(term: string): Promise<boolean> {
    await this.ensureLoaded();
    return this.entries.has(normalizeNotepadEntry(term));
  }

  upsert(input: GlossaryUpsertInput) {
    return this.change(draft => {
      const term = input.term.trim().replace(/\s+/g, " ");
      const key = normalizeNotepadEntry(term);
      if (!key) throw new Error("术语内容不能为空。");
      const now = (input.now ?? new Date()).toISOString();
      const old = draft.get(key);
      const entry: GlossaryEntry = {
        key,
        term: old?.term || term,
        phonetic: old?.phonetic || input.phonetic?.trim() || undefined,
        definition: old?.definition || input.definition.trim(),
        example: old?.example || input.example?.trim() || undefined,
        engine: old?.engine || input.engine?.trim() || undefined,
        sourceTitle: old?.sourceTitle || input.sourceTitle?.trim() || undefined,
        category: old?.category || input.category?.trim() || undefined,
        note: old?.note || input.note?.trim() || undefined,
        createdAt: old?.createdAt ?? now,
        updatedAt: now,
      };
      draft.set(key, entry);
      return { entry: { ...entry }, alreadyExisted: !!old, total: draft.size };
    });
  }

  edit(key: string, fields: Pick<GlossaryEntry, "definition" | "category" | "note">) {
    return this.change(draft => {
      const previous = draft.get(key);
      if (!previous) throw new Error("词条已移除，请刷新列表。");
      draft.set(key, {
        ...previous,
        definition: fields.definition.trim(),
        category: fields.category?.trim() || undefined,
        note: fields.note?.trim() || undefined,
        updatedAt: new Date().toISOString(),
      });
    });
  }

  // Import is deliberately additive. It cannot overwrite an existing personal definition.
  async importBackup(raw: string) {
    const entries = parseGlossary(raw);
    return this.change(draft => {
      let added = 0;
      for (const entry of entries) {
        if (draft.has(entry.key)) continue;
        draft.set(entry.key, entry);
        added++;
      }
      return { added, skipped: entries.length - added };
    });
  }

  remove(termOrKey: string) {
    return this.change(draft => {
      const removed = draft.delete(normalizeNotepadEntry(termOrKey));
      return { removed, total: draft.size };
    });
  }

  clear(expectedCount?: number): Promise<void> {
    return this.change(draft => {
      if (expectedCount !== undefined && expectedCount !== draft.size) {
        throw new Error("术语本已发生变化，请刷新后重新确认。");
      }
      draft.clear();
    });
  }
}
