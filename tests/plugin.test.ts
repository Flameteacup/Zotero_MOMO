import { afterEach, describe, expect, it, vi } from "vitest";
import { MomoTranslatePlugin as plugin } from "../src/main";
import { playPronunciation } from "../src/ui/popupControls";
import { GlossaryService } from "../src/services/glossary";
import type { ReaderPopupEvent, ZoteroLike } from "../src/core/types";

class ElementStub {
  className = "";
  textContent = "";
  disabled = false;
  classList = { add() {}, remove() {} };
  hidden = false;
  value = "";
  setAttribute() {}
  click = () => {};
  change = () => {};
  appendChild() {}
  addEventListener(type: string, handler: () => void) {
    if (type === "click") this.click = handler;
    if (type === "change") this.change = handler;
  }
}

async function start(config: Record<string, unknown> = {}) {
  const prefs: Record<string, unknown> = { maimemoToken: "mock", notepadId: "np", appendMode: "flat", ...config };
  const pad = { id: "np", title: "Test", content: "old", tags: [], brief: "", status: "UNPUBLISHED" };
  let handler: (event: ReaderPopupEvent) => void;
  const openPreferences = vi.fn();
  const unregister = vi.fn();
  const zotero: ZoteroLike = {
    Prefs: { get: (k) => prefs[k.split(".").pop()!], set() {} },
    Reader: { registerEventListener(_, fn) { handler = fn; }, unregisterEventListener() {} },
    PreferencePanes: { register: () => "pane-id", unregister },
    Utilities: { Internal: { openPreferences } },
    HTTP: {
      async request(method, url, options) {
        const u = new URL(url);
        if (u.pathname.endsWith("/vocabulary")) {
          return { status: 200, responseText: "", response: { voc: { id: "word", spelling: u.searchParams.get("spelling") } } };
        }
        if (u.pathname.endsWith("/notepads/np")) {
          if (method === "POST") Object.assign(pad, JSON.parse(options!.body!).notepad);
          return { status: 200, responseText: "", response: { notepad: { ...pad } } };
        }
        return { status: 200, responseText: "", response: { fanyi: { tran: "译文" } } };
      },
    },
  };
  vi.stubGlobal("Zotero", zotero);
  await plugin.startup({ id: "plugin-id", rootURI: "", version: "test" });
  const popup = (text: string) => {
    const nodes: ElementStub[] = [];
    const doc = {
      head: new ElementStub(), getElementById: () => null,
      createElement() {
        const node = new ElementStub();
        nodes.push(node);
        return node;
      },
    } as unknown as Document;
    handler({ doc, params: { annotation: { text } }, append() {} });
    return (name: string) => nodes.find(node => node.className.split(" ").includes(name))!;
  };
  const select = (text: string) => popup(text)("momo-popup-action");
  return { pad, select, popup, openPreferences, unregister, zotero };
}

afterEach(async () => {
  await plugin.shutdown();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("reader lifecycle", () => {
  it("opens and unregisters the pane by the ID Zotero assigned", async () => {
    const { select, openPreferences, unregister } = await start({ maimemoToken: "" });
    select("word").click();
    expect(openPreferences).toHaveBeenCalledWith("pane-id");
    await plugin.shutdown();
    expect(unregister).toHaveBeenCalledWith("pane-id");
  });

  it("rechecks vocabulary after a lookup error instead of writing an unchecked word", async () => {
    const { select, pad } = await start();
    const manager = plugin.getManager()!;
    const lookup = vi.spyOn(manager.client, "queryVocabulary").mockRejectedValueOnce(new Error("rate limit"));
    const action = select("studied");
    await vi.waitFor(() => expect(action.textContent).toBe("重新检测"));
    action.click();
    await vi.waitFor(() => expect(action.textContent).toBe("+ 加入墨墨"));
    expect(lookup.mock.calls.map((args) => args[1])).toEqual(["study", "study", "studied"]);
    expect(pad.content).toBe("old");
    action.click();
    await manager.flushPendingWrites();
    expect(pad.content).toBe("old\nstudy");
  });

  it.each(["unconfigured", "offline", "in vocabulary"])(
    "allows local collection while MaiMemo is %s", async mode => {
      const { popup, pad } = await start(mode === "unconfigured" ? { maimemoToken: "" } : {});
      if (mode === "offline") {
        vi.spyOn(plugin.getManager()!.client, "queryVocabulary").mockRejectedValue(new Error("offline"));
      }
      const find = popup("classifier");
      const local = find("momo-popup-local");
      await vi.waitFor(() => expect(local.disabled).toBe(false));
      expect(find("momo-popup-action").textContent).toBe(
        mode === "unconfigured" ? "去配置墨墨" : mode === "offline" ? "重新检测" : "+ 加入墨墨",
      );
      local.click();
      const glossary = plugin.getGlossary()!;
      await plugin.shutdown();
      expect((await glossary.list())[0]).toMatchObject({ term: "classifier", definition: "译文" });
      expect(pad.content).toBe("old");
    },
  );

  it("only offers manual local collection for scientific notation", async () => {
    const { popup, pad } = await start({ autoAdd: true, autoSaveGlossary: true, translateMode: "word_only" });
    const resolve = vi.spyOn(plugin.getManager()!, "resolveWord");
    const find = popup("CO₂");
    expect(find("momo-popup-action").hidden).toBe(true);
    const local = find("momo-popup-local");
    await vi.waitFor(() => expect(local.disabled).toBe(false));
    expect(await plugin.getGlossary()!.count()).toBe(0);
    local.click();
    await vi.waitFor(() => expect(local.textContent).toContain("已存术语本"));
    expect((await plugin.getGlossary()!.list())[0].term).toBe("CO₂");
    expect(resolve).not.toHaveBeenCalled();
    expect(pad.content).toBe("old");
  });

  it("copies full text and ignores late results from a previous engine", async () => {
    const { popup, zotero } = await start();
    const copy = vi.fn();
    zotero.Utilities.Internal.copyTextToClipboard = copy;
    let finish!: () => void;
    vi.spyOn(plugin.getTranslator()!, "translate")
      .mockImplementationOnce(() => new Promise(resolve => {
        finish = () => resolve({ query: "sonar", engine: "old", meanings: [], translatedText: "晚到" });
      }))
      .mockResolvedValueOnce({ query: "sonar", engine: "current", meanings: [], translatedText: "声呐" });
    const find = popup("sonar");
    const select = find("momo-popup-select");
    select.value = "deepl";
    select.change();
    await vi.waitFor(() => expect(find("momo-popup-engine").textContent).toBe("current"));
    finish();
    await Promise.resolve();
    find("momo-copy-text").click();
    find("momo-copy-def").click();
    find("momo-copy-both").click();
    expect(copy.mock.calls).toEqual([["sonar"], ["声呐"], ["sonar\n声呐"]]);
    expect(find("momo-popup-engine").textContent).toBe("current");
  });

  it("drains both windows' pending lookups and writes before shutdown returns", async () => {
    const { select, pad } = await start({ autoAdd: true });
    const first = select("apple");
    const second = select("orange");
    await plugin.shutdown();
    expect(pad.content.split("\n").sort()).toEqual(["apple", "old", "orange"]);
    expect(first.textContent).toContain("已自动加入");
    expect(second.textContent).toContain("已自动加入");
  });

  it("saves unrecorded professional terms to local glossary with translation metadata and paper title", async () => {
    const prefs: Record<string, unknown> = {
      maimemoToken: "mock",
      notepadId: "np",
      appendMode: "flat",
      autoSaveGlossary: false,
    };
    let handler!: (event: ReaderPopupEvent) => void;
    const zotero: ZoteroLike = {
      Prefs: { get: (k) => prefs[k.split(".").pop()!], set() {} },
      Reader: { registerEventListener(_, fn) { handler = fn; }, unregisterEventListener() {} },
      PreferencePanes: { register: () => "pane-id", unregister() {} },
      Utilities: { Internal: { openPreferences() {} } },
      Items: {
        get(id: number) {
          if (id === 10) return { isAttachment: () => true, parentID: 20 };
          if (id === 20) return { isAttachment: () => false, getField: (f: string) => (f === "title" ? "Multibeam Survey Paper" : "") };
          return undefined;
        },
      },
      HTTP: {
        async request(_method, url) {
          const u = new URL(url);
          if (u.pathname.endsWith("/vocabulary")) {
            return { status: 404, responseText: "", response: { message: "not found" } };
          }
          if (u.hostname === "dict.youdao.com") {
            return {
              status: 200,
              responseText: "",
              response: {
                ec: {
                  word: [
                    {
                      usphone: "mʌltiˈbiːm",
                      trs: [{ tr: [{ l: { i: ["n. 多波束，多束"] } }] }],
                    },
                  ],
                },
                blng_sents_part: {
                  "sentence-pair": [
                    { sentence: "Multibeam sonar maps the seafloor.", "sentence-translation": "多波束声呐测绘海底。" },
                  ],
                },
              },
            };
          }
          return { status: 200, responseText: "", response: { notepad: { id: "np", title: "Test", content: "", tags: [], brief: "", status: "UNPUBLISHED" } } };
        },
      },
    };
    vi.stubGlobal("Zotero", zotero);
    await plugin.startup({ id: "plugin-id", rootURI: "", version: "test" });

    const select = (text: string) => {
      const nodes: ElementStub[] = [];
      const doc = {
        head: new ElementStub(),
        getElementById: () => null,
        createElement() {
          const node = new ElementStub();
          nodes.push(node);
          return node;
        },
      } as unknown as Document;
      handler({ reader: { itemID: 10 }, doc, params: { annotation: { text } }, append() {} });
      return nodes.find((node) => node.className.includes("momo-popup-local"))!;
    };

    const action = select("multibeam");
    await vi.waitFor(() => expect(action.textContent).toBe("+ 存术语本"));
    expect(action.disabled).toBe(false);

    action.click();
    await vi.waitFor(() => expect(action.textContent).toBe("✓ 已存术语本"));

    const saved = await plugin.getGlossary()!.list();
    expect(saved).toHaveLength(1);
    expect(saved[0].term).toBe("multibeam");
    expect(saved[0].phonetic).toBe("/mʌltiˈbiːm/");
    expect(saved[0].definition).toBe("n. 多波束，多束");
    expect(saved[0].example).toBe("Multibeam sonar maps the seafloor. — 多波束声呐测绘海底。");
    expect(saved[0].sourceTitle).toBe("Multibeam Survey Paper");

    // Re-selecting the same unrecorded word shows already in glossary
    const second = select("multibeam");
    await vi.waitFor(() => expect(second.textContent).toBe("✓ 已在术语本"));
    expect(second.disabled).toBe(true);
  });

  it("auto-saves unrecorded words with translation before shutdown when autoSaveGlossary is enabled", async () => {
    const prefs: Record<string, unknown> = {
      maimemoToken: "mock",
      notepadId: "np",
      appendMode: "flat",
      autoSaveGlossary: true,
    };
    let handler!: (event: ReaderPopupEvent) => void;
    const zotero: ZoteroLike = {
      Prefs: { get: (k) => prefs[k.split(".").pop()!], set() {} },
      Reader: { registerEventListener(_, fn) { handler = fn; }, unregisterEventListener() {} },
      PreferencePanes: { register: () => "pane-id", unregister() {} },
      Utilities: { Internal: { openPreferences() {} } },
      HTTP: {
        async request(_method, url) {
          const u = new URL(url);
          if (u.pathname.endsWith("/vocabulary")) {
            return { status: 404, responseText: "", response: { message: "not found" } };
          }
          if (u.hostname === "dict.youdao.com") {
            await new Promise((resolve) => setTimeout(resolve, 15));
            return {
              status: 200,
              responseText: "",
              response: {
                ec: { word: [{ trs: [{ tr: [{ l: { i: ["adj. 水深测量的"] } }] }] }] },
              },
            };
          }
          return { status: 200, responseText: "", response: {} };
        },
      },
    };
    vi.stubGlobal("Zotero", zotero);
    await plugin.startup({ id: "plugin-id", rootURI: "", version: "test" });

    const nodes: ElementStub[] = [];
    const doc = {
      head: new ElementStub(),
      getElementById: () => null,
      createElement() {
        const node = new ElementStub();
        nodes.push(node);
        return node;
      },
    } as unknown as Document;
    handler({ doc, params: { annotation: { text: "bathymetric" } }, append() {} });
    const action = nodes.find((node) => node.className.includes("momo-popup-local"))!;

    const glossary = plugin.getGlossary()!;
    await plugin.shutdown();
    expect(action.textContent).toBe("✓ 已自动存术语本");
    const items = await glossary.list();
    expect(items).toHaveLength(1);
    expect(items[0].term).toBe("bathymetric");
    expect(items[0].definition).toBe("adj. 水深测量的");
  });
});

describe("pronunciation", () => {
  it("chooses the requested voice and handles missing speech support", () => {
    const notify = vi.fn();
    const speak = vi.fn();
    const doc = {
      defaultView: {
        speechSynthesis: { getVoices: () => [{ lang: "en-US" }, { lang: "en_GB" }], speak },
        SpeechSynthesisUtterance: class { constructor(public text: string) {} },
      },
    } as unknown as Document;
    playPronunciation(doc, "sonar", "en-GB", notify);
    expect(speak).toHaveBeenCalledWith(expect.objectContaining({
      text: "sonar", lang: "en-GB", voice: { lang: "en_GB" },
    }));
    expect(notify).not.toHaveBeenCalled();
    playPronunciation({} as Document, "sonar", "en-US", notify);
    expect(notify).toHaveBeenCalledWith(expect.stringContaining("语音"), true);
  });
});

describe("preferences pane", () => {
  it("clears a deleted notepadId and syncs renamed titles when loading notepads", async () => {
    const prefs: Record<string, unknown> = {
      maimemoToken: "mock-token",
      notepadId: "deleted-id",
      notepadTitle: "Old Deleted Pad",
    };
    const invalidateCache = vi.fn();
    let returnedPads = [
      { id: "np-1", title: "Pad 1", status: "UNPUBLISHED", brief: "", content: "", tags: [] },
      { id: "np-2", title: "Pad 2", status: "UNPUBLISHED", brief: "", content: "", tags: [] },
    ];

    class PrefElement {
      value = "";
      checked = false;
      hidden = false;
      disabled = false;
      type = "text";
      textContent = "";
      className = "";
      attrs = new Map<string, string>();
      children: PrefElement[] = [];
      listeners = new Map<string, Array<() => void | Promise<void>>>();
      getAttribute(k: string) { return this.attrs.get(k) ?? null; }
      setAttribute(k: string, v: string) { this.attrs.set(k, v); }
      appendChild(child: PrefElement) { this.children.push(child); }
      addEventListener(type: string, fn: () => void | Promise<void>) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      async trigger(type: string) {
        for (const fn of this.listeners.get(type) ?? []) await fn();
      }
    }

    const elements = new Map<string, PrefElement>();
    const ids = [
      "momo-translate-pref-pane", "momo-token-input", "momo-token-toggle",
      "momo-test-connect", "momo-status-banner", "momo-notepad-select",
      "momo-refresh-cache", "momo-new-notepad-title", "momo-new-notepad-word",
      "momo-create-notepad", "momo-auto-add", "momo-enable-lemmatize",
      "momo-verify-vocab", "momo-append-mode", "momo-translate-engine",
      "momo-translate-mode", "momo-openai-panel", "momo-openai-base-url",
      "momo-openai-api-key", "momo-openai-model", "momo-deepl-panel",
      "momo-deepl-api-key", "momo-deepl-free",
    ];
    for (const id of ids) elements.set(id, new PrefElement());

    const mockDoc = {
      getElementById: (id: string) => elements.get(id) ?? null,
      createElementNS: () => new PrefElement(),
      addEventListener() {},
      removeEventListener() {},
    };
    const mockZotero = {
      Prefs: {
        get: (k: string) => prefs[k.split(".").pop()!],
        set: (k: string, v: unknown) => { prefs[k.split(".").pop()!] = v; },
      },
      MomoTranslate: {
        getManager: () => ({
          listNotepads: async () => returnedPads,
          invalidateCache,
        }),
        getTranslator: () => ({ clearCache() {} }),
      },
    };
    vi.stubGlobal("document", mockDoc);
    vi.stubGlobal("Zotero", mockZotero);
    vi.stubGlobal("window", { document: mockDoc, Zotero: mockZotero });

    vi.resetModules();
    await import("../src/ui/preferences");

    const testConnectBtn = elements.get("momo-test-connect")!;
    const selectEl = elements.get("momo-notepad-select")!;
    await testConnectBtn.trigger("click");

    expect(selectEl.value).toBe("");
    expect(prefs.notepadId).toBe("");
    expect(prefs.notepadTitle).toBe("");
    expect(invalidateCache).toHaveBeenCalledTimes(1);

    // Also verifies renamed notepad title gets synced when ID still exists
    prefs.notepadId = "np-1";
    prefs.notepadTitle = "Outdated Title";
    returnedPads = [
      { id: "np-1", title: "Renamed Pad 1", status: "UNPUBLISHED", brief: "", content: "", tags: [] },
      { id: "np-2", title: "Pad 2", status: "UNPUBLISHED", brief: "", content: "", tags: [] },
    ];
    await testConnectBtn.trigger("click");

    expect(selectEl.value).toBe("np-1");
    expect(prefs.notepadTitle).toBe("Renamed Pad 1");
  });

  it("renders, filters, deletes, and exports local glossary entries in preferences", async () => {
    const prefs: Record<string, unknown> = { autoSaveGlossary: false };
    let rawStore: string | null = null;
    const glossary = new GlossaryService({
      getPath: () => "/mock/momo-translate-glossary.json",
      async load() { return rawStore; },
      async save(data: string) { rawStore = data; },
    });
    await glossary.upsert({
      term: "multibeam",
      phonetic: "/mʌltiˈbiːm/",
      definition: "n. 多波束",
      sourceTitle: "Acoustic Survey",
      now: new Date("2026-12-21T10:00:00Z"),
    });
    await glossary.upsert({
      term: "bathymetry",
      definition: "n. 水深测量",
      now: new Date("2026-12-20T10:00:00Z"),
    });

    class PrefElement {
      value = "";
      checked = false;
      hidden = false;
      disabled = false;
      type = "text";
      _textContent = "";
      className = "";
      attrs = new Map<string, string>();
      children: PrefElement[] = [];
      listeners = new Map<string, Array<() => void | Promise<void>>>();
      get textContent() { return this._textContent; }
      set textContent(v: string) {
        this._textContent = v;
        if (v === "") this.children = [];
      }
      getAttribute(k: string) { return this.attrs.get(k) ?? null; }
      setAttribute(k: string, v: string) { this.attrs.set(k, v); }
      appendChild(child: PrefElement) { this.children.push(child); }
      addEventListener(type: string, fn: () => void | Promise<void>) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      async trigger(type: string) {
        for (const fn of this.listeners.get(type) ?? []) await fn();
      }
      findAll(predicate: (el: PrefElement) => boolean): PrefElement[] {
        const out: PrefElement[] = [];
        const walk = (el: PrefElement) => {
          if (predicate(el)) out.push(el);
          for (const c of el.children) walk(c);
        };
        walk(this);
        return out;
      }
    }

    const elements = new Map<string, PrefElement>();
    const ids = [
      "momo-translate-pref-pane", "momo-token-input", "momo-token-toggle",
      "momo-test-connect", "momo-status-banner", "momo-notepad-select",
      "momo-refresh-cache", "momo-new-notepad-title", "momo-new-notepad-word",
      "momo-create-notepad", "momo-auto-add", "momo-enable-lemmatize",
      "momo-verify-vocab", "momo-append-mode", "momo-translate-engine",
      "momo-translate-mode", "momo-openai-panel", "momo-openai-base-url",
      "momo-openai-api-key", "momo-openai-model", "momo-deepl-panel",
      "momo-deepl-api-key", "momo-deepl-free",
      "momo-auto-save-glossary", "momo-glossary-summary", "momo-glossary-path",
      "momo-glossary-search", "momo-glossary-refresh", "momo-export-md",
      "momo-export-anki", "momo-export-csv", "momo-glossary-clear",
      "momo-glossary-status", "momo-glossary-list",
      "momo-backup", "momo-restore", "momo-category-filter",
    ];
    for (const id of ids) elements.set(id, new PrefElement());

    const writeUTF8 = vi.fn().mockResolvedValue(undefined);
    const readUTF8 = vi.fn();
    const mockFilePicker = class {
      modeOpen = 0;
      modeSave = 1;
      returnOK = 0;
      returnReplace = 2;
      defaultString = "";
      file = { path: "/tmp/export.tsv" };
      init() {}
      appendFilter() {}
      async show() { return 0; }
    };
    const mockDoc = {
      getElementById: (id: string) => elements.get(id) ?? null,
      createElementNS: () => new PrefElement(),
      addEventListener() {},
      removeEventListener() {},
    };
    const mockZotero = {
      Prefs: {
        get: (k: string) => prefs[k.split(".").pop()!],
        set: (k: string, v: unknown) => { prefs[k.split(".").pop()!] = v; },
      },
      MomoTranslate: {
        getManager: () => ({ listNotepads: async () => [], invalidateCache() {} }),
        getTranslator: () => ({ clearCache() {} }),
        getGlossary: () => glossary,
      },
    };
    vi.stubGlobal("document", mockDoc);
    vi.stubGlobal("Zotero", mockZotero);
    vi.stubGlobal("window", { document: mockDoc, Zotero: mockZotero, confirm: () => true });
    vi.stubGlobal("ChromeUtils", { importESModule: () => ({ FilePicker: mockFilePicker }) });
    vi.stubGlobal("IOUtils", { writeUTF8, readUTF8 });

    vi.resetModules();
    await import("../src/ui/preferences");

    const listEl = elements.get("momo-glossary-list")!;
    const summaryEl = elements.get("momo-glossary-summary")!;
    await vi.waitFor(() => expect(summaryEl.textContent).toContain("2 条"));
    expect(listEl.findAll((el) => el.className === "momo-glossary-item")).toHaveLength(2);

    // Search filter
    const searchEl = elements.get("momo-glossary-search")!;
    searchEl.value = "acoustic";
    await searchEl.trigger("input");
    expect(listEl.findAll((el) => el.className === "momo-glossary-item")).toHaveLength(1);
    expect(summaryEl.textContent).toContain("筛选显示 1 条");

    // Export Anki TSV
    await elements.get("momo-export-anki")!.trigger("click");
    expect(writeUTF8).toHaveBeenCalledTimes(1);
    expect(writeUTF8.mock.calls[0][0]).toBe("/tmp/export.tsv");
    expect(writeUTF8.mock.calls[0][1]).toContain("#separator:tab");
    expect(writeUTF8.mock.calls[0][1]).toContain("multibeam");

    const field = (selector: string) => listEl.findAll(el => el.className.includes(selector))[0];
    await field("momo-glossary-edit").trigger("click");
    field("momo-edit-category").value = "声学";
    field("momo-edit-definition").value = "多波束";
    field("momo-edit-note").value = "仪器";
    await field("momo-edit-save").trigger("click");
    searchEl.value = "";
    const category = elements.get("momo-category-filter")!;
    category.value = "声学";
    await category.trigger("change");
    expect(summaryEl.textContent).toContain("筛选显示 1 条");
    expect(field("momo-glossary-note").textContent).toContain("仪器");

    await elements.get("momo-backup")!.trigger("click");
    const backup = writeUTF8.mock.calls[1][1];
    expect(JSON.parse(backup).entries).toHaveLength(2);
    expect(backup).toContain("声学");

    // Delete single entry
    const delBtn = listEl.findAll((el) => el.className.includes("momo-glossary-del"))[0];
    await delBtn.trigger("click");
    expect(await glossary.count()).toBe(1);
    expect(await glossary.has("multibeam")).toBe(false);
    readUTF8.mockResolvedValueOnce(backup);
    await elements.get("momo-restore")!.trigger("click");
    expect((await glossary.list()).find(e => e.key === "multibeam")).toMatchObject({
      category: "声学", definition: "多波束", note: "仪器",
    });
    expect(elements.get("momo-glossary-status")!.textContent).toContain("跳过 1 条");
  });
});
