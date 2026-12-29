import { describe, expect, it, vi } from "vitest";
import {
  formatDefinitionFromTranslation,
  formatGlossaryForAnkiTsv,
  formatGlossaryForCsv,
  formatGlossaryForMarkdown,
  getExportFileMeta,
} from "../src/core/glossaryExport";
import type { GlossaryEntry } from "../src/core/types";
import { createZoteroGlossaryStorage, GlossaryService, type GlossaryStorageAdapter } from "../src/services/glossary";

function createMemoryStorage(initial: string | null = null): GlossaryStorageAdapter & {
  getRaw(): string | null;
  saveCount(): number;
} {
  let raw = initial;
  let saves = 0;
  return {
    getPath: () => "/mock/profile/momo-translate-glossary.json",
    async load() {
      return raw;
    },
    async save(data: string) {
      raw = data;
      saves++;
    },
    getRaw: () => raw,
    saveCount: () => saves,
  };
}

describe("GlossaryService", () => {
  it("upserts, deduplicates, merges missing fields, and preserves createdAt", async () => {
    const storage = createMemoryStorage();
    const service = new GlossaryService(storage);

    const t1 = new Date("2026-12-20T08:00:00.000Z");
    const first = await service.upsert({
      term: "Multibeam",
      phonetic: "/mʌltiˈbiːm/",
      definition: "n. 多波束",
      now: t1,
    });
    expect(first.alreadyExisted).toBe(false);
    expect(first.total).toBe(1);
    expect(first.entry.key).toBe("multibeam");

    const t2 = new Date("2026-12-21T09:00:00.000Z");
    const dup = await service.upsert({
      term: "  multibeam  ",
      definition: "",
      example: "multibeam bathymetric data",
      sourceTitle: "Sediment Classification",
      now: t2,
    });
    expect(dup.alreadyExisted).toBe(true);
    expect(dup.total).toBe(1);
    expect(dup.entry.term).toBe("Multibeam");
    expect(dup.entry.phonetic).toBe("/mʌltiˈbiːm/");
    expect(dup.entry.definition).toBe("n. 多波束");
    expect(dup.entry.example).toBe("multibeam bathymetric data");
    expect(dup.entry.sourceTitle).toBe("Sediment Classification");
    expect(dup.entry.createdAt).toBe(t1.toISOString());
    expect(dup.entry.updatedAt).toBe(t2.toISOString());

    expect(await service.has("MULTIBEAM")).toBe(true);
    expect(await service.count()).toBe(1);
  });

  it("sorts list newest-first, removes entries, clears, and persists across reloads", async () => {
    const storage = createMemoryStorage();
    const service = new GlossaryService(storage);

    await service.upsert({ term: "bathymetry", definition: "水深测量", now: new Date("2026-12-19T10:00:00Z") });
    await service.upsert({ term: "backscatter", definition: "后向散射", now: new Date("2026-12-21T10:00:00Z") });

    const reloaded = new GlossaryService(storage);
    const items = await reloaded.list();
    expect(items.map((e) => e.term)).toEqual(["backscatter", "bathymetry"]);

    const rm = await reloaded.remove("Bathymetry");
    expect(rm.removed).toBe(true);
    expect(rm.total).toBe(1);
    expect(await reloaded.has("bathymetry")).toBe(false);

    await reloaded.clear();
    expect(await reloaded.count()).toBe(0);
    expect(JSON.parse(storage.getRaw()!).entries).toEqual([]);
  });

  it.each(["{not valid json!!!", "", "{}", '{"version":2,"entries":[]}', '[{"key":"sonar"}]'])(
    "keeps invalid or unknown data intact (%s)", async raw => {
      const storage = createMemoryStorage(raw);
      const service = new GlossaryService(storage);
      await expect(service.list()).rejects.toThrow(/保留原文件/);
      await expect(service.upsert({ term: "sonar", definition: "声呐" })).rejects.toThrow();
      expect(storage.saveCount()).toBe(0);
      expect(storage.getRaw()).toBe(raw);
    },
  );

  it("retries transient read failures without overwriting existing entries", async () => {
    const storage = createMemoryStorage();
    await new GlossaryService(storage).upsert({ term: "old", definition: "旧" });
    vi.spyOn(storage, "load").mockRejectedValueOnce(new Error("read failed"));
    const service = new GlossaryService(storage);
    await expect(service.clear()).rejects.toThrow("read failed");
    await service.upsert({ term: "new", definition: "新" });
    expect(await service.count()).toBe(2);
  });

  it("rolls back add, edit, removal and clear on write failure, including queued adds", async () => {
    const storage = createMemoryStorage();
    const service = new GlossaryService(storage);
    const save = vi.spyOn(storage, "save");
    const fail = () => save.mockRejectedValueOnce(new Error("disk full"));
    fail();
    const bad = service.upsert({ term: "bad", definition: "x" });
    const good = service.upsert({ term: "ok", definition: "y" });
    await expect(bad).rejects.toThrow("disk full");
    await good;
    expect(await service.has("bad")).toBe(false);
    expect(await new GlossaryService(storage).has("bad")).toBe(false);
    const snapshot = await service.list();
    for (const attempt of [
      () => service.edit("ok", { definition: "changed" }),
      () => service.remove("ok"),
      () => service.clear(),
    ]) {
      fail();
      await expect(attempt()).rejects.toThrow("disk full");
      expect(await service.list()).toEqual(snapshot);
    }
    await service.flushPendingWrites();
  });

  it("backs up the prior disk snapshot, uses a temporary path, and detects external edits", async () => {
    const files = new Map<string, string>();
    const writeUTF8 = vi.fn(async (path: string, data: string) => { files.set(path, data); });
    vi.stubGlobal("IOUtils", {
      exists: async (path: string) => files.has(path),
      readUTF8: async (path: string) => files.get(path),
      writeUTF8,
    });
    vi.stubGlobal("PathUtils", { profileDir: "/fake", join: (...parts: string[]) => parts.join("/") });
    try {
      const service = new GlossaryService(createZoteroGlossaryStorage());
      const path = service.getStoragePath()!;
      await service.upsert({ term: "old", definition: "old def" });
      const first = files.get(path)!;
      expect(writeUTF8).toHaveBeenCalledWith(path, first, { tmpPath: path + ".tmp", flush: true });
      await service.clear();
      expect(files.get(path + ".bak")).toBe(first);
      files.set(path, "external");
      await expect(service.upsert({ term: "other", definition: "" })).rejects.toThrow(/已变更/);
      expect(files.get(path)).toBe("external");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("edits, reloads and imports backups without overwriting a newer definition", async () => {
    const storage = createMemoryStorage();
    const service = new GlossaryService(storage);
    await service.upsert({ term: "MBES", definition: "旧" });
    await service.edit("mbes", { definition: "多波束测深仪", category: " 水声学 ", note: "保留缩写" });
    const raw = storage.getRaw()!;
    const fresh = new GlossaryService(createMemoryStorage());
    expect(await fresh.importBackup(raw)).toEqual({ added: 1, skipped: 0 });
    expect((await fresh.list())[0]).toMatchObject({ term: "MBES", category: "水声学", note: "保留缩写" });
    await fresh.edit("mbes", { definition: "个人释义" });
    expect(await fresh.importBackup(raw)).toEqual({ added: 0, skipped: 1 });
    await expect(fresh.importBackup("bad data")).rejects.toThrow();
    expect((await fresh.list())[0].definition).toBe("个人释义");
  });

  it("serializes concurrent writes without losing entries", async () => {
    const written: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const storage: GlossaryStorageAdapter = {
      async load() {
        return null;
      },
      async save(data: string) {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await new Promise((resolve) => setTimeout(resolve, 10));
        written.push(data);
        inFlight--;
      },
    };
    const service = new GlossaryService(storage);
    await Promise.all([
      service.upsert({ term: "termA", definition: "A" }),
      service.upsert({ term: "termB", definition: "B" }),
      service.upsert({ term: "termC", definition: "C" }),
    ]);
    await service.flushPendingWrites();
    expect(maxInFlight).toBe(1);
    const finalParsed = JSON.parse(written[written.length - 1]);
    expect(finalParsed.entries.map((e: GlossaryEntry) => e.term).sort()).toEqual(["termA", "termB", "termC"]);
  });

  it("preserves new entries if a stale settings pane requests a clear", async () => {
    const service = new GlossaryService(createMemoryStorage());
    await service.upsert({ term: "sonar", definition: "声呐" });
    await expect(service.clear(0)).rejects.toThrow(/刷新/);
    expect(await service.count()).toBe(1);
  });

  it("rejects empty term input", async () => {
    const service = new GlossaryService(createMemoryStorage());
    await expect(service.upsert({ term: "   ", definition: "x" })).rejects.toThrow();
  });
});

describe("glossary exporters", () => {
  const sampleEntries: GlossaryEntry[] = [
    {
      key: "multibeam",
      term: "multibeam",
      phonetic: "/mʌltiˈbiːm/",
      definition: "n. 多波束，多束",
      example: "High precision multibeam data\tline2\nnext",
      sourceTitle: 'Paper "A", <Vol 1> | Test',
      createdAt: "2026-12-21T10:00:00.000Z",
      updatedAt: "2026-12-21T10:00:00.000Z",
    },
    {
      key: "bathymetric",
      term: "bathymetric",
      definition: "adj. 水深测量的",
      createdAt: "2026-12-20T08:00:00.000Z",
      updatedAt: "2026-12-20T08:00:00.000Z",
    },
  ];

  it("formats definitions from TranslationResult", () => {
    expect(formatDefinitionFromTranslation(null)).toBe("");
    expect(
      formatDefinitionFromTranslation({
        engine: "有道词典",
        query: "multibeam",
        meanings: [
          { partOfSpeech: "n.", definition: "多波束" },
          { partOfSpeech: "", definition: "多束" },
        ],
      }),
    ).toBe("n. 多波束；多束");
    expect(
      formatDefinitionFromTranslation({
        engine: "Google 翻译",
        query: "deep sea",
        meanings: [],
        translatedText: "深海\n区域",
      }),
    ).toBe("深海 区域");
  });

  it("exports Anki TSV with headers, HTML escaping, and sanitized tabs/newlines", () => {
    const tsv = formatGlossaryForAnkiTsv(sampleEntries);
    const lines = tsv.trimEnd().split("\n");
    expect(lines.slice(0, 3)).toEqual(["#separator:tab", "#html:true", "#tags column:3"]);
    expect(lines.length).toBe(5);

    const row1Cols = lines[3].split("\t");
    expect(row1Cols.length).toBe(3);
    expect(row1Cols[0]).toBe("multibeam");
    expect(row1Cols[1]).toContain("<i>/mʌltiˈbiːm/</i>");
    expect(row1Cols[1]).toContain("n. 多波束，多束");
    expect(row1Cols[1]).toContain("例句：High precision multibeam data line2 next");
    expect(row1Cols[1]).toContain("来源：《Paper &quot;A&quot;, &lt;Vol 1&gt; | Test》");
    expect(row1Cols[2]).toBe("zotero-glossary");
  });

  it("exports RFC-4180 CSV with UTF-8 BOM", () => {
    const csv = formatGlossaryForCsv(sampleEntries);
    expect(csv.startsWith("\uFEFFTerm,Phonetic,Definition,Example,Source,AddedDate\r\n")).toBe(true);
    expect(csv).toContain('"High precision multibeam data\tline2\nnext"');
    expect(csv).toContain('"Paper ""A"", <Vol 1> | Test"');
  });

  it("exports Obsidian-ready Markdown grouped by date descending with escaped pipes", () => {
    const md = formatGlossaryForMarkdown(sampleEntries, new Date("2026-12-21T12:00:00Z"));
    expect(md).toContain("title: Zotero 专业术语本");
    expect(md).toContain("count: 2");
    expect(md).toContain("tags: [zotero-glossary]");
    const idx21 = md.indexOf("## 2026-12-21");
    const idx20 = md.indexOf("## 2026-12-20");
    expect(idx21).toBeGreaterThan(-1);
    expect(idx20).toBeGreaterThan(idx21);
    expect(md).toContain("\\| Test");
    expect(md).toContain("<br>next");
  });

  it("exports user notes and categories in every study format", () => {
    const entries = [{ ...sampleEntries[0], category: "声学", note: "个人备注" }];
    for (const output of [formatGlossaryForAnkiTsv(entries), formatGlossaryForCsv(entries),
      formatGlossaryForMarkdown(entries)]) {
      expect(output).toContain("声学");
      expect(output).toContain("个人备注");
    }
  });

  it("returns appropriate export file metadata", () => {
    const now = new Date(2026, 11, 21);
    expect(getExportFileMeta("markdown", now).filename).toBe("zotero-glossary-2026-12-21.md");
    expect(getExportFileMeta("anki_tsv", now).filename).toBe("zotero-glossary-anki-2026-12-21.tsv");
    expect(getExportFileMeta("csv", now).filename).toBe("zotero-glossary-2026-12-21.csv");
    vi.restoreAllMocks();
  });
});
