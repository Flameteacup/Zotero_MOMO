import { describe, expect, it, vi } from "vitest";
import { classifySelection } from "../src/core/lemmatizer";
import type { HttpClient, HttpRequestOptions, HttpResponse } from "../src/core/types";
import { MaiMemoApiError, MaiMemoClient, MaiMemoManager } from "../src/services/maimemo";

const FAKE_TOKEN = "test-token-123";

function createMockHttp(
  handler: (opts: HttpRequestOptions) => Promise<HttpResponse> | HttpResponse,
): { http: HttpClient; calls: HttpRequestOptions[] } {
  const calls: HttpRequestOptions[] = [];
  const http: HttpClient = {
    async request(opts) {
      calls.push(opts);
      return handler(opts);
    },
  };
  return { http, calls };
}

describe("MaiMemoClient", () => {
  it("requests the documented memo endpoint and advances by one full page", async () => {
    const first = Array.from({ length: 10 }, (_, i) => ({ id: String(i), title: `Pad ${i}` }));
    const { http, calls } = createMockHttp(({ url }) => ({
      status: 200, text: "",
      json: { notepads: url.endsWith("offset=0") ? first : [{ id: "10", title: "Last" }] },
    }));
    const list = await new MaiMemoClient(http).listNotepads(FAKE_TOKEN);
    expect(list).toHaveLength(11);
    expect(calls.map(({ method, url }) => `${method} ${url}`)).toEqual([
      "GET https://open.maimemo.com/open/api/v1/memo/notepads?limit=10&offset=0",
      "GET https://open.maimemo.com/open/api/v1/memo/notepads?limit=10&offset=10",
    ]);
  });

  it("uses the memo paths, update id and structured WORD entries from the official schema", async () => {
    const pad = { id: "np", title: "Vocab", brief: "", status: "UNPUBLISHED", tags: [], content: "apple",
      list: [{ type: "CHAPTER", data: { chapter: "Fruit" } }, { type: "WORD", data: { chapter: "Fruit", word: "apple" } }] };
    const { http, calls } = createMockHttp(() => ({ status: 200, text: "", json: { notepad: pad } }));
    const client = new MaiMemoClient(http);
    await client.createNotepad(FAKE_TOKEN, { title: "Vocab", content: "apple" });
    expect((await client.getNotepad(FAKE_TOKEN, "np")).list).toEqual(["apple"]);
    await client.updateNotepad(FAKE_TOKEN, "np", pad);
    expect(calls.map(({ method, url }) => `${method} ${new URL(url).pathname}`)).toEqual([
      "POST /open/api/v1/memo/notepads", "GET /open/api/v1/memo/notepads/np", "POST /open/api/v1/memo/notepads/np",
    ]);
    expect(JSON.parse(calls[2].body!)).toMatchObject({ id: "np", notepad: { content: "apple" } });
  });

  it("does not report a malformed reply as a successful connection with no pads", async () => {
    const { http } = createMockHttp(() => ({ status: 200, text: "", json: { message: "Invalid parameters" } }));
    await expect(new MaiMemoClient(http).listNotepads(FAKE_TOKEN)).rejects.toMatchObject({ code: "API_ERROR" });
  });

  it("supports wrapped notepad lists with bearer authorization", async () => {
    const { http, calls } = createMockHttp((opts) => {
      if (opts.url.includes("offset=0")) {
        return {
          status: 200,
          text: "",
          json: {
            success: true,
            data: {
              notepads: [
                { id: "np-1", title: "Paper Vocab", brief: "b1", content: "alpha", status: "UNPUBLISHED", tags: ["Zotero"] },
              ],
            },
          },
        };
      }
      return { status: 200, text: "", json: { notepads: [] } };
    });

    const client = new MaiMemoClient(http);
    const list = await client.listNotepads(FAKE_TOKEN);
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe("np-1");
    expect(calls[0].headers?.Authorization).toBe(`Bearer ${FAKE_TOKEN}`);
  });

  it("caches vocabulary lookups and normalizes both data.voc and root voc", async () => {
    const { http, calls } = createMockHttp((opts) => {
      if (opts.url.includes("spelling=ephemeral")) {
        return {
          status: 200,
          text: "",
          json: { data: { voc: { id: "voc-1", spelling: "ephemeral" } } },
        };
      }
      if (opts.url.includes("spelling=ubiquitous")) {
        return {
          status: 200,
          text: "",
          json: { voc: { id: "voc-2", spelling: "ubiquitous" } },
        };
      }
      return { status: 404, text: "", json: { message: "not found" } };
    });

    const client = new MaiMemoClient(http);
    expect(await client.queryVocabulary(FAKE_TOKEN, "Ephemeral")).toEqual({
      id: "voc-1",
      spelling: "ephemeral",
    });
    expect(await client.queryVocabulary(FAKE_TOKEN, "ephemeral")).toEqual({
      id: "voc-1",
      spelling: "ephemeral",
    });
    expect(await client.queryVocabulary(FAKE_TOKEN, "ubiquitous")).toEqual({
      id: "voc-2",
      spelling: "ubiquitous",
    });
    expect(await client.queryVocabulary(FAKE_TOKEN, "zzqxj")).toBeNull();
    // Second ephemeral lookup hit cache -> only 3 HTTP calls total
    expect(calls).toHaveLength(3);
    expect(calls[0].url).toBe("https://open.maimemo.com/open/api/v1/memo/vocabulary?spelling=ephemeral");
  });

  it("maps HTTP 401 and 429 into semantic MaiMemoApiError codes", async () => {
    const { http: authHttp } = createMockHttp(() => ({
      status: 401,
      text: "",
      json: { message: "Invalid token" },
    }));
    const authClient = new MaiMemoClient(authHttp);
    await expect(authClient.listNotepads(FAKE_TOKEN)).rejects.toMatchObject({
      code: "AUTH",
      status: 401,
    });

    const { http: rateHttp } = createMockHttp(() => ({
      status: 429,
      text: "",
      json: { message: "Too many requests" },
    }));
    const rateClient = new MaiMemoClient(rateHttp);
    await expect(rateClient.listNotepads(FAKE_TOKEN)).rejects.toBeInstanceOf(MaiMemoApiError);
    await expect(rateClient.listNotepads(FAKE_TOKEN)).rejects.toMatchObject({
      code: "RATE_LIMIT",
    });
  });

  it("enforces local sliding-window rate guard before hitting network", async () => {
    let now = 1_000_000;
    const { http } = createMockHttp(() => ({
      status: 200,
      text: "",
      json: { data: { notepads: [] } },
    }));
    const client = new MaiMemoClient(http, { now: () => now });
    for (let i = 0; i < 18; i++) {
      await client.listNotepads(FAKE_TOKEN);
    }
    await expect(client.listNotepads(FAKE_TOKEN)).rejects.toMatchObject({
      code: "RATE_LIMIT",
    });
    // Advance past 10s window
    now += 11_000;
    await expect(client.listNotepads(FAKE_TOKEN)).resolves.toEqual([]);
  });

  it("enforces 5-hour sliding-window rate guard and recovers after 5 hours", async () => {
    let now = 1_000_000;
    const { http } = createMockHttp(() => ({
      status: 200,
      text: "",
      json: { data: { notepads: [] } },
    }));
    const client = new MaiMemoClient(http, {
      now: () => now,
      rateLimits: { per10s: 100, per60s: 100, per5h: 3 },
    });

    await client.listNotepads(FAKE_TOKEN);
    now += 61_000;
    await client.listNotepads(FAKE_TOKEN);
    now += 61_000;
    await client.listNotepads(FAKE_TOKEN);

    await expect(client.listNotepads(FAKE_TOKEN)).rejects.toMatchObject({
      code: "RATE_LIMIT",
      status: 429,
    });

    // Advance past 5 hours from the very first request
    now += 5 * 60 * 60 * 1000 + 1000;
    await expect(client.listNotepads(FAKE_TOKEN)).resolves.toEqual([]);
  });
});

describe("MaiMemoManager", () => {
  it("creates a private pad with the user's first word and caches it", async () => {
    const { http, calls } = createMockHttp(({ body }) => ({
      status: 200, text: "", json: { data: { notepad: { ...JSON.parse(body!).notepad, id: "created" } } },
    }));
    const manager = new MaiMemoManager(new MaiMemoClient(http));
    const pad = await manager.createNotepad(FAKE_TOKEN, " Zotero ", " algorithm ", "flat");
    expect(pad).toMatchObject({ id: "created", status: "UNPUBLISHED", title: "Zotero", content: "algorithm" });
    expect(await manager.isWordInNotepad(FAKE_TOKEN, pad.id, "algorithm")).toBe(true);
    expect(calls.map((call) => call.method)).toEqual(["POST"]);
  });

  it("retains the submitted title and first word when creation returns only an ID", async () => {
    const { http, calls } = createMockHttp(() => ({ status: 201, text: "", json: { notepad: { id: "np" } } }));
    const manager = new MaiMemoManager(new MaiMemoClient(http));
    const created = await manager.createNotepad(FAKE_TOKEN, "Zotero", "apple", "flat");
    expect(created).toMatchObject({ title: "Zotero", id: "np", content: "apple" });
    expect(await manager.isWordInNotepad(FAKE_TOKEN, "np", "apple")).toBe(true);
    expect(calls).toHaveLength(1);
  });

  it("rejects blank first words without posting and never retries a rejected creation", async () => {
    const { http, calls } = createMockHttp(() => ({
      status: 200, text: "", json: { success: false, message: "云词库不存在" },
    }));
    const manager = new MaiMemoManager(new MaiMemoClient(http));
    await expect(manager.createNotepad(FAKE_TOKEN, "Zotero", "   ", "date_section")).rejects.toThrow("单词或短语");
    expect(calls).toHaveLength(0);
    await expect(manager.createNotepad(FAKE_TOKEN, "Zotero", "apple", "date_section")).rejects.toThrow("云词库不存在");
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0].body!).notepad.content).toMatch(/^#\d{4}-\d{2}-\d{2}\napple$/);
  });

  it("resolves lemma first and reports whether original surface form is also in vocab", async () => {
    const vocabDb: Record<string, { id: string; spelling: string }> = {
      analysis: { id: "v-analysis", spelling: "analysis" },
      study: { id: "v-study", spelling: "study" },
      studied: { id: "v-studied", spelling: "studied" },
    };
    const { http } = createMockHttp((opts) => {
      const m = opts.url.match(/spelling=([^&]+)/);
      const key = m ? decodeURIComponent(m[1]) : "";
      if (vocabDb[key]) {
        return { status: 200, text: "", json: { data: { voc: vocabDb[key] } } };
      }
      return { status: 404, text: "", json: { message: "not found" } };
    });

    const manager = new MaiMemoManager(new MaiMemoClient(http));

    const r1 = await manager.resolveWord(FAKE_TOKEN, classifySelection("analyses"), {
      enableLemmatize: true,
      verifyInVocab: true,
    });
    expect(r1).toMatchObject({
      eligible: true,
      original: "analyses",
      targetWord: "analysis",
      isLemmatized: true,
      originalInVocab: false,
    });

    const r2 = await manager.resolveWord(FAKE_TOKEN, classifySelection("studied"), {
      enableLemmatize: true,
      verifyInVocab: true,
    });
    expect(r2).toMatchObject({
      eligible: true,
      original: "studied",
      targetWord: "study",
      isLemmatized: true,
      originalInVocab: true,
    });

    const r3 = await manager.resolveWord(FAKE_TOKEN, classifySelection("foobarbazxyz"), {
      enableLemmatize: true,
      verifyInVocab: true,
    });
    expect(r3).toMatchObject({
      eligible: false,
      reason: "not_in_vocab",
    });
  });

  it("breaks early on first matched lemma candidate and queries original at most once", async () => {
    const vocabDb: Record<string, { id: string; spelling: string }> = {
      run: { id: "v-run", spelling: "run" },
      running: { id: "v-running", spelling: "running" },
    };
    const { http, calls } = createMockHttp((opts) => {
      const m = opts.url.match(/spelling=([^&]+)/);
      const key = m ? decodeURIComponent(m[1]) : "";
      if (vocabDb[key]) {
        return { status: 200, text: "", json: { data: { voc: vocabDb[key] } } };
      }
      return { status: 404, text: "", json: { message: "not found" } };
    });

    const manager = new MaiMemoManager(new MaiMemoClient(http));
    const resolved = await manager.resolveWord(FAKE_TOKEN, classifySelection("running"), {
      enableLemmatize: true,
      verifyInVocab: true,
    });

    expect(resolved).toMatchObject({
      eligible: true,
      original: "running",
      targetWord: "run",
      isLemmatized: true,
      originalInVocab: true,
    });
    // Only queries `run` (matched, early break) and `running` (original check) — skips `rune`/`runn`
    expect(calls).toHaveLength(2);
    expect(calls.map((c) => decodeURIComponent(c.url.split("spelling=")[1]))).toEqual([
      "run",
      "running",
    ]);
  });

  it("coalesces concurrent addWordToNotepad calls into a single GET+POST and preserves metadata", async () => {
    let remoteNotepad = {
      id: "np-sync",
      title: "My Research Vocab",
      brief: "Keep this brief",
      content: "#2026-12-21\nexisting",
      tags: ["Research", "Zotero"],
      status: "UNPUBLISHED",
    };
    let getCount = 0;
    const postedPayloads: Array<Record<string, unknown>> = [];

    const { http } = createMockHttp(async (opts) => {
      // Simulate async network jitter
      await new Promise((r) => setTimeout(r, 10));
      if (opts.method === "GET") {
        getCount++;
        return {
          status: 200,
          text: "",
          json: { data: { notepad: { ...remoteNotepad } } },
        };
      }
      if (opts.method === "POST") {
        const body = JSON.parse(opts.body ?? "{}") as { notepad: typeof remoteNotepad };
        postedPayloads.push(body.notepad as unknown as Record<string, unknown>);
        remoteNotepad = { ...remoteNotepad, ...body.notepad };
        return {
          status: 200,
          text: "",
          json: { data: { notepad: { ...remoteNotepad } } },
        };
      }
      return { status: 400, text: "", json: {} };
    });

    const manager = new MaiMemoManager(new MaiMemoClient(http), { defaultBatchDelayMs: 30 });
    const fixedDate = new Date(2026, 11, 21);

    // Fire 3 concurrent writes including a duplicate
    const [a, b, c] = await Promise.all([
      manager.addWordToNotepad(FAKE_TOKEN, "np-sync", "alpha", "date_section", fixedDate),
      manager.addWordToNotepad(FAKE_TOKEN, "np-sync", "beta", "date_section", fixedDate),
      manager.addWordToNotepad(FAKE_TOKEN, "np-sync", "ALPHA", "date_section", fixedDate),
    ]);

    expect(a.added).toBe(true);
    expect(b.added).toBe(true);
    expect(c.added).toBe(false);
    expect(c.alreadyExisted).toBe(true);
    expect(a.totalWords).toBe(3);
    expect(b.totalWords).toBe(3);
    expect(c.totalWords).toBe(3);
    expect(remoteNotepad.content).toBe("#2026-12-21\nexisting\nalpha\nbeta");
    // Coalesced into exactly 1 GET and 1 POST
    expect(getCount).toBe(1);
    expect(postedPayloads).toHaveLength(1);
    expect(postedPayloads[0]).toMatchObject({
      title: "My Research Vocab",
      brief: "Keep this brief",
      tags: ["Research", "Zotero"],
      status: "UNPUBLISHED",
    });
  });

  it("flushes debounced auto-add batches immediately on flushPendingWrites", async () => {
    let remoteNotepad = {
      id: "np-flush",
      title: "Flush Test",
      brief: "",
      content: "#2026-12-21\ninit",
      tags: [],
      status: "UNPUBLISHED",
    };
    let getCount = 0;
    let postCount = 0;

    const { http } = createMockHttp((opts) => {
      if (opts.method === "GET") {
        getCount++;
        return { status: 200, text: "", json: { data: { notepad: { ...remoteNotepad } } } };
      }
      if (opts.method === "POST") {
        postCount++;
        const body = JSON.parse(opts.body ?? "{}") as { notepad: typeof remoteNotepad };
        remoteNotepad = { ...remoteNotepad, ...body.notepad };
        return { status: 200, text: "", json: { data: { notepad: { ...remoteNotepad } } } };
      }
      return { status: 400, text: "", json: {} };
    });

    const manager = new MaiMemoManager(new MaiMemoClient(http));
    const fixedDate = new Date(2026, 11, 21);

    // Queue with a long 10s debounce (simulating autoAdd)
    const p1 = manager.addWordToNotepad(FAKE_TOKEN, "np-flush", "gamma", "date_section", fixedDate, {
      batchDelayMs: 10_000,
    });
    const p2 = manager.addWordToNotepad(FAKE_TOKEN, "np-flush", "delta", "date_section", fixedDate, {
      batchDelayMs: 10_000,
    });

    // Not flushed yet
    expect(getCount).toBe(0);
    expect(postCount).toBe(0);

    await manager.flushPendingWrites();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.added).toBe(true);
    expect(r2.added).toBe(true);
    expect(getCount).toBe(1);
    expect(postCount).toBe(1);
    expect(remoteNotepad.content).toBe("#2026-12-21\ninit\ngamma\ndelta");
  });

  const complete = { id: "np", title: "Test", brief: "", tags: [], status: "UNPUBLISHED", content: "old" };

  it.each([
    { content: undefined }, { content: null }, { content: "", list: ["old"] },
    { id: "another" }, { tags: undefined }, { brief: undefined }, { status: "DELETED" },
  ])("refuses to overwrite an incomplete or mismatched detail: %j", async (fields) => {
    const { http, calls } = createMockHttp(() => ({
      status: 200, text: "", json: { notepad: { ...complete, ...fields } },
    }));
    const manager = new MaiMemoManager(new MaiMemoClient(http), { defaultBatchDelayMs: 0 });
    await expect(manager.addWordToNotepad(FAKE_TOKEN, "np", "new")).rejects.toMatchObject({ code: "API_ERROR" });
    expect(calls.map((c) => c.method)).toEqual(["GET"]);
  });

  it.each([null, {}, { success: true }, { notepad: complete }, { notepad: { ...complete, id: "other", content: "old\nnew" } }])(
    "does not cache unconfirmed writes for response %j", async (json) => {
      const { http } = createMockHttp(({ method }) => ({
        status: 200, text: "", json: method === "GET" ? { notepad: complete } : json,
      }));
      const manager = new MaiMemoManager(new MaiMemoClient(http), { defaultBatchDelayMs: 0 });
      await expect(manager.addWordToNotepad(FAKE_TOKEN, "np", "new", "flat")).rejects.toMatchObject({ code: "API_ERROR" });
      expect(manager.getCachedWordCount("np")).toBeNull();
    },
  );

  it("accepts genuinely empty pads and confirms a success-only reply by reading back", async () => {
    let content = "";
    const { http, calls } = createMockHttp(({ method, body }) => {
      if (method === "POST") {
        content = JSON.parse(body!).notepad.content;
        return { status: 200, text: "", json: { success: true } };
      }
      return { status: 200, text: "", json: { notepad: { ...complete, content } } };
    });
    const manager = new MaiMemoManager(new MaiMemoClient(http), { defaultBatchDelayMs: 0 });
    await expect(manager.addWordToNotepad(FAKE_TOKEN, "np", "new", "flat")).resolves.toMatchObject({ added: true });
    expect(calls.map((c) => c.method)).toEqual(["GET", "POST", "GET"]);
  });

  it("tolerates server-normalized line endings and trailing newlines on write confirmation", async () => {
    const { http } = createMockHttp(({ method }) => ({
      status: 200,
      text: "",
      json: {
        notepad:
          method === "GET"
            ? complete
            : { ...complete, content: "old\r\nnew\r\n" },
      },
    }));
    const manager = new MaiMemoManager(new MaiMemoClient(http), { defaultBatchDelayMs: 0 });
    await expect(manager.addWordToNotepad(FAKE_TOKEN, "np", "new", "flat")).resolves.toMatchObject({
      added: true,
      alreadyExisted: false,
    });
  });

  it("shares simultaneous cache misses only within the same notepad", async () => {
    const { http, calls } = createMockHttp(({ url }) => {
      const id = url.split("/").pop();
      return { status: 200, text: "", json: { notepad: { ...complete, id, content: id } } };
    });
    const manager = new MaiMemoManager(new MaiMemoClient(http));
    expect(await Promise.all([
      manager.isWordInNotepad(FAKE_TOKEN, "alpha", "alpha"),
      manager.isWordInNotepad(FAKE_TOKEN, "alpha", "beta"),
      manager.isWordInNotepad(FAKE_TOKEN, "beta", "beta"),
    ])).toEqual([true, false, true]);
    expect(calls).toHaveLength(2);
  });

  it("uses 5-minute TTL cache for isWordInNotepad checks", async () => {
    let now = 10_000;
    const getSpy = vi.fn(() => ({
      status: 200,
      text: "",
      json: {
        data: {
          notepad: {
            id: "np-cache",
            title: "Cache Test",
            brief: "",
            content: "#2026-12-21\nserendipity",
            tags: [],
            status: "UNPUBLISHED",
          },
        },
      },
    }));
    const http: HttpClient = { request: async () => getSpy() };
    const manager = new MaiMemoManager(new MaiMemoClient(http), {
      cacheTtlMs: 300_000,
      now: () => now,
    });

    expect(await manager.isWordInNotepad(FAKE_TOKEN, "np-cache", "serendipity")).toBe(true);
    expect(await manager.isWordInNotepad(FAKE_TOKEN, "np-cache", "absent")).toBe(false);
    expect(getSpy).toHaveBeenCalledTimes(1);

    now += 301_000;
    expect(await manager.isWordInNotepad(FAKE_TOKEN, "np-cache", "serendipity")).toBe(true);
    expect(getSpy).toHaveBeenCalledTimes(2);
  });
});
