import { generateLemmaCandidates } from "../core/lemmatizer";
import { appendWordToContent, normalizeNotepadEntry, parseNotepadWords } from "../core/notepadParser";
import type {
  AppendMode,
  CleanedSelection,
  HttpClient,
  MaiMemoNotepad,
  MaiMemoVocab,
  ResolvedWord,
} from "../core/types";

export const MAIMEMO_API_BASE = "https://open.maimemo.com/open/api/v1/memo";

export type MaiMemoErrorCode = "AUTH" | "RATE_LIMIT" | "NOT_FOUND" | "NETWORK" | "API_ERROR";

export class MaiMemoApiError extends Error {
  public readonly status: number;
  public readonly code: MaiMemoErrorCode;

  constructor(message: string, status: number, code: MaiMemoErrorCode) {
    super(message);
    this.name = "MaiMemoApiError";
    this.status = status;
    this.code = code;
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function extractErrorMessage(json: unknown, fallback: string): string {
  const root = asRecord(json);
  if (!root) return fallback;
  if (typeof root.message === "string" && root.message.trim()) return root.message.trim();
  if (typeof root.error === "string" && root.error.trim()) return root.error.trim();
  const errors = root.errors;
  if (Array.isArray(errors) && errors.length > 0) {
    const first = errors[0];
    if (typeof first === "string") return first;
    const firstRec = asRecord(first);
    if (firstRec && typeof firstRec.msg === "string") return firstRec.msg;
    if (firstRec && typeof firstRec.message === "string") return firstRec.message;
  }
  return fallback;
}

function normalizeNotepad(raw: unknown): MaiMemoNotepad | null {
  const rec = asRecord(raw);
  if (!rec) return null;
  const id = typeof rec.id === "string" ? rec.id : "";
  if (!id) return null;
  const tags = Array.isArray(rec.tags)
    ? rec.tags.filter((t): t is string => typeof t === "string")
    : [];
  const list = Array.isArray(rec.list)
    ? rec.list.flatMap((item): string[] => {
        if (typeof item === "string") return [item];
        const entry = asRecord(item);
        const word = entry?.type === "WORD" ? asRecord(entry.data)?.word : undefined;
        return typeof word === "string" ? [word] : [];
      })
    : undefined;
  return {
    id,
    title: typeof rec.title === "string" ? rec.title : "未命名云词本",
    brief: typeof rec.brief === "string" ? rec.brief : "",
    content: typeof rec.content === "string" ? rec.content : "",
    tags,
    status: typeof rec.status === "string" ? rec.status : "UNPUBLISHED",
    list,
    updatedTime: typeof rec.updated_time === "string"
      ? rec.updated_time
      : typeof rec.updated_at === "string"
        ? rec.updated_at
        : undefined,
  };
}

function extractNotepadsList(json: unknown): MaiMemoNotepad[] {
  const root = asRecord(json);
  const data = asRecord(root?.data) ?? root;
  const items = data?.notepads ?? data?.list ?? root?.notepads ?? root?.list;
  if (!Array.isArray(items)) {
    throw new MaiMemoApiError("墨墨未返回有效的云词本列表，请重试。", 200, "API_ERROR");
  }
  return items.map(normalizeNotepad).filter((n): n is MaiMemoNotepad => n !== null);
}

function normalizeContentForConfirm(content: string): string {
  return content.replace(/\r\n/g, "\n").trim();
}

function extractSingleNotepad(json: unknown): Record<string, unknown> | null {
  const root = asRecord(json);
  if (!root) return null;
  const data = asRecord(root.data) ?? root;
  return asRecord(data.notepad ?? root.notepad ?? data);
}

function extractVocab(json: unknown): MaiMemoVocab | null {
  const root = asRecord(json);
  if (!root) return null;
  const data = asRecord(root.data) ?? root;
  const vocRaw = asRecord(data.voc) ?? asRecord(root.voc) ?? (typeof data.id === "string" && typeof data.spelling === "string" ? data : null);
  if (!vocRaw) return null;
  const id = typeof vocRaw.id === "string" ? vocRaw.id : typeof vocRaw.id === "number" ? String(vocRaw.id) : "";
  const spelling = typeof vocRaw.spelling === "string" ? vocRaw.spelling : "";
  if (!id || !spelling) return null;
  return { id, spelling };
}

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;

export interface RateLimitConfig {
  per10s?: number;
  per60s?: number;
  per5h?: number;
}

/**
 * Low-level MaiMemo Open API client with 3-tier sliding-window rate-limit protection
 * (official limits: <=20 req / 10s, <=40 req / 60s, <=2000 req / 5h).
 */
export class MaiMemoClient {
  private readonly http: HttpClient;
  private readonly baseUrl: string;
  private readonly now: () => number;
  private readonly limits: Required<RateLimitConfig>;
  private readonly requestTimestamps: number[] = [];
  private readonly vocabCache = new Map<string, MaiMemoVocab | null>();
  private readonly maxVocabCacheSize = 500;

  constructor(
    http: HttpClient,
    options?: {
      baseUrl?: string;
      now?: () => number;
      rateLimits?: RateLimitConfig;
    },
  ) {
    this.http = http;
    this.baseUrl = (options?.baseUrl ?? MAIMEMO_API_BASE).replace(/\/+$/, "");
    this.now = options?.now ?? (() => Date.now());
    this.limits = {
      per10s: options?.rateLimits?.per10s ?? 18,
      per60s: options?.rateLimits?.per60s ?? 38,
      per5h: options?.rateLimits?.per5h ?? 1950,
    };
  }

  clearVocabCache(): void {
    this.vocabCache.clear();
  }

  private checkRateLimit(): void {
    const t = this.now();
    // Prune timestamps older than 5 hours
    while (this.requestTimestamps.length > 0 && t - this.requestTimestamps[0] > FIVE_HOURS_MS) {
      this.requestTimestamps.shift();
    }
    let last10s = 0;
    let last60s = 0;
    for (let i = this.requestTimestamps.length - 1; i >= 0; i--) {
      const age = t - this.requestTimestamps[i];
      if (age <= 60_000) {
        last60s++;
        if (age <= 10_000) {
          last10s++;
        }
      } else {
        break;
      }
    }
    if (last10s >= this.limits.per10s) {
      throw new MaiMemoApiError(
        "请求过于频繁（墨墨限制 10 秒内最多 20 次），请稍后再试。",
        429,
        "RATE_LIMIT",
      );
    }
    if (last60s >= this.limits.per60s) {
      throw new MaiMemoApiError(
        "请求过于频繁（墨墨限制 60 秒内最多 40 次），请稍后再试。",
        429,
        "RATE_LIMIT",
      );
    }
    if (this.requestTimestamps.length >= this.limits.per5h) {
      throw new MaiMemoApiError(
        "请求过于频繁（墨墨限制 5 小时内最多 2000 次），请稍后再试。",
        429,
        "RATE_LIMIT",
      );
    }
    this.requestTimestamps.push(t);
  }

  private async requestJson(
    token: string,
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ): Promise<{ status: number; json: unknown; text: string }> {
    const cleanToken = token.trim();
    if (!cleanToken) {
      throw new MaiMemoApiError("尚未配置墨墨 API Token。", 401, "AUTH");
    }

    this.checkRateLimit();

    const headers: Record<string, string> = {
      Accept: "application/json",
      Authorization: `Bearer ${cleanToken}`,
    };
    let serializedBody: string | undefined;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(body);
    }

    let res;
    try {
      res = await this.http.request({
        method,
        url: `${this.baseUrl}${path}`,
        headers,
        body: serializedBody,
        timeoutMs: 12_000,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      throw new MaiMemoApiError(`连接墨墨 API 失败：${msg}`, 0, "NETWORK");
    }

    if (res.status === 401 || res.status === 403) {
      throw new MaiMemoApiError(
        "墨墨 API Token 无效或无权限，请在设置中重新检查 Token。",
        res.status,
        "AUTH",
      );
    }
    if (res.status === 429) {
      throw new MaiMemoApiError(
        "已触发墨墨 API 频控限制，请稍等片刻再重试。",
        res.status,
        "RATE_LIMIT",
      );
    }
    if (res.status === 404) {
      const detail = extractErrorMessage(res.json, "未找到对应资源");
      throw new MaiMemoApiError(detail, 404, "NOT_FOUND");
    }
    if (res.status < 200 || res.status >= 300) {
      const detail = extractErrorMessage(res.json, `墨墨 API 返回异常状态码 ${res.status}`);
      throw new MaiMemoApiError(detail, res.status, "API_ERROR");
    }

    // Some MaiMemo responses return HTTP 200 with `{ success: false, ... }`
    const root = asRecord(res.json);
    if (root && root.success === false) {
      const detail = extractErrorMessage(res.json, "墨墨 API 请求失败");
      throw new MaiMemoApiError(detail, res.status, "API_ERROR");
    }

    return res;
  }

  async listNotepads(token: string): Promise<MaiMemoNotepad[]> {
    const all: MaiMemoNotepad[] = [];
    const limit = 10;
    for (let offset = 0; ; offset += limit) {
      const res = await this.requestJson(token, "GET", `/notepads?limit=${limit}&offset=${offset}`);
      const batch = extractNotepadsList(res.json);
      const previousCount = all.length;
      for (const item of batch) {
        if (!all.some((existing) => existing.id === item.id)) {
          all.push(item);
        }
      }
      if (batch.length < limit || all.length === previousCount) break;
    }

    return all;
  }

  async getNotepad(token: string, notepadId: string): Promise<MaiMemoNotepad> {
    const res = await this.requestJson(token, "GET", `/notepads/${encodeURIComponent(notepadId)}`);
    const raw = extractSingleNotepad(res.json);
    if (!raw || raw.id !== notepadId || typeof raw.content !== "string" ||
        typeof raw.title !== "string" || typeof raw.brief !== "string" ||
        !Array.isArray(raw.tags) || !raw.tags.every((tag) => typeof tag === "string") ||
        (raw.status !== "PUBLISHED" && raw.status !== "UNPUBLISHED") ||
        (!raw.content.trim() && Array.isArray(raw.list) && raw.list.length > 0)) {
      throw new MaiMemoApiError("云词本详情不完整或不匹配，已停止同步以保护原内容。", res.status, "API_ERROR");
    }
    return normalizeNotepad(raw)!;
  }

  async createNotepad(
    token: string,
    input: {
      title: string;
      brief?: string;
      content: string;
      tags?: string[];
      status?: "PUBLISHED" | "UNPUBLISHED";
    },
  ): Promise<MaiMemoNotepad> {
    const content = input.content.trim();
    if (!content) throw new Error("请先填写要加入新词本的单词或短语。");
    const payload = {
      notepad: {
        status: input.status ?? "UNPUBLISHED",
        title: input.title.trim(),
        brief: input.brief ?? "Zotero 论文生词本",
        content,
        tags: input.tags ?? [],
      },
    };
    const res = await this.requestJson(token, "POST", "/notepads", payload);
    const raw = extractSingleNotepad(res.json);
    if (!raw || typeof raw.id !== "string" || !raw.id.trim()) {
      throw new MaiMemoApiError("未能解析新词本 ID", res.status, "API_ERROR");
    }
    return normalizeNotepad({ ...payload.notepad, ...raw })!;
  }

  async updateNotepad(
    token: string,
    notepadId: string,
    notepad: Pick<MaiMemoNotepad, "title" | "brief" | "content" | "tags" | "status">,
  ): Promise<MaiMemoNotepad> {
    const payload = {
      id: notepadId,
      notepad: {
        status: notepad.status === "PUBLISHED" ? "PUBLISHED" : "UNPUBLISHED",
        title: notepad.title,
        brief: notepad.brief,
        content: notepad.content,
        tags: Array.isArray(notepad.tags) ? notepad.tags : [],
      },
    };
    const res = await this.requestJson(
      token,
      "POST",
      `/notepads/${encodeURIComponent(notepadId)}`,
      payload,
    );
    const raw = extractSingleNotepad(res.json);
    const updated = normalizeNotepad(raw);
    const error = new MaiMemoApiError("未能确认云词本已更新，请刷新后重试。", res.status, "API_ERROR");
    if (updated && updated.id !== notepadId) throw error;
    if (updated && typeof raw?.content === "string") {
      if (normalizeContentForConfirm(updated.content) !== normalizeContentForConfirm(notepad.content)) {
        throw error;
      }
      return updated;
    }
    if (asRecord(res.json)?.success !== true) throw error;
    const confirmed = await this.getNotepad(token, notepadId);
    if (normalizeContentForConfirm(confirmed.content) !== normalizeContentForConfirm(notepad.content)) {
      throw error;
    }
    return confirmed;
  }

  async queryVocabulary(token: string, spelling: string): Promise<MaiMemoVocab | null> {
    const key = spelling.trim().toLowerCase();
    if (!key) return null;

    if (this.vocabCache.has(key)) {
      return this.vocabCache.get(key) ?? null;
    }

    let vocab: MaiMemoVocab | null = null;
    try {
      const res = await this.requestJson(
        token,
        "GET",
        `/vocabulary?spelling=${encodeURIComponent(key)}`,
      );
      vocab = extractVocab(res.json);
    } catch (err) {
      if (err instanceof MaiMemoApiError && err.code === "NOT_FOUND") {
        vocab = null;
      } else {
        throw err;
      }
    }

    if (this.vocabCache.size >= this.maxVocabCacheSize) {
      const oldestKey = this.vocabCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.vocabCache.delete(oldestKey);
      }
    }
    this.vocabCache.set(key, vocab);
    return vocab;
  }
}

export interface NotepadCacheState {
  notepadId: string;
  token: string;
  wordSet: Set<string>;
  fetchedAt: number;
}

export interface AddWordResult {
  added: boolean;
  alreadyExisted: boolean;
  word: string;
  totalWords: number;
}

export interface AddWordOptions {
  batchDelayMs?: number;
}

interface PendingWriteItem {
  word: string;
  appendMode: AppendMode;
  date?: Date;
  resolve: (result: AddWordResult) => void;
  reject: (err: unknown) => void;
}

interface PendingBatch {
  token: string;
  notepadId: string;
  items: PendingWriteItem[];
  firstQueuedAt: number;
  fireAt: number;
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * High-level coordinator adding:
 * - Lemma candidate resolution verified against MaiMemo vocabulary (early break)
 * - 5-minute TTL local notepad word-set cache
 * - Debounced batch-merge writes serialized via promise mutex (1 GET + 1 POST per batch)
 */
export class MaiMemoManager {
  public readonly client: MaiMemoClient;
  private readonly cacheTtlMs: number;
  private readonly defaultBatchDelayMs: number;
  private readonly maxBatchWaitMs: number;
  private readonly now: () => number;
  private cache: NotepadCacheState | null = null;
  private readonly cacheLoads = new Map<string, Promise<Set<string>>>();
  private writeChain: Promise<void> = Promise.resolve();
  private readonly pendingBatches = new Map<string, PendingBatch>();

  constructor(
    client: MaiMemoClient,
    options?: {
      cacheTtlMs?: number;
      defaultBatchDelayMs?: number;
      maxBatchWaitMs?: number;
      now?: () => number;
    },
  ) {
    this.client = client;
    this.cacheTtlMs = options?.cacheTtlMs ?? 5 * 60 * 1000;
    this.defaultBatchDelayMs = options?.defaultBatchDelayMs ?? 150;
    this.maxBatchWaitMs = options?.maxBatchWaitMs ?? 4000;
    this.now = options?.now ?? (() => Date.now());
  }

  invalidateCache(): void {
    this.cache = null;
  }

  getCachedWordCount(notepadId: string): number | null {
    if (!this.cache || this.cache.notepadId !== notepadId) return null;
    return this.cache.wordSet.size;
  }

  private isCacheValid(token: string, notepadId: string): boolean {
    if (!this.cache) return false;
    if (this.cache.notepadId !== notepadId) return false;
    if (this.cache.token !== token.trim()) return false;
    return this.now() - this.cache.fetchedAt < this.cacheTtlMs;
  }

  async listNotepads(token: string): Promise<MaiMemoNotepad[]> {
    return this.client.listNotepads(token);
  }

  async createNotepad(
    token: string,
    title: string,
    firstWord: string,
    appendMode: AppendMode,
  ): Promise<MaiMemoNotepad> {
    const { content } = appendWordToContent("", firstWord, appendMode);
    const created = await this.client.createNotepad(token, { title, content });
    this.cache = {
      notepadId: created.id,
      token: token.trim(),
      wordSet: parseNotepadWords(created.content, created.list),
      fetchedAt: this.now(),
    };
    return created;
  }

  async refreshNotepadCache(token: string, notepadId: string) {
    const notepad = await this.client.getNotepad(token, notepadId);
    const wordSet = parseNotepadWords(notepad.content, notepad.list);
    this.cache = {
      notepadId,
      token: token.trim(),
      wordSet,
      fetchedAt: this.now(),
    };
    return { count: wordSet.size, notepad, wordSet };
  }

  async isWordInNotepad(token: string, notepadId: string, word: string): Promise<boolean> {
    const normalized = normalizeNotepadEntry(word);
    if (this.cache && this.isCacheValid(token, notepadId)) return this.cache.wordSet.has(normalized);

    const key = `${token.trim()}::${notepadId}`;
    let load = this.cacheLoads.get(key);
    if (!load) {
      load = this.refreshNotepadCache(token, notepadId)
        .then(({ wordSet }) => wordSet)
        .finally(() => this.cacheLoads.delete(key));
      this.cacheLoads.set(key, load);
    }
    return (await load).has(normalized);
  }

  async resolveWord(
    token: string,
    selection: CleanedSelection,
    options: { enableLemmatize: boolean; verifyInVocab: boolean },
  ): Promise<ResolvedWord> {
    if (selection.kind === "empty") {
      return {
        eligible: false,
        reason: "empty",
        original: "",
        targetWord: "",
        isLemmatized: false,
        originalInVocab: false,
        candidates: [],
      };
    }

    if (selection.kind === "sentence" || selection.kind === "term") {
      return {
        eligible: false,
        reason: "sentence",
        original: selection.cleaned,
        targetWord: "",
        isLemmatized: false,
        originalInVocab: false,
        candidates: [],
      };
    }

    const original = selection.normalized;
    const candidates =
      options.enableLemmatize && selection.kind === "word"
        ? generateLemmaCandidates(selection.cleaned)
        : [original];

    if (!options.verifyInVocab) {
      const targetWord = candidates[0] ?? original;
      return {
        eligible: true,
        original,
        targetWord,
        isLemmatized: targetWord !== original,
        originalInVocab: true,
        candidates,
      };
    }

    let matched: MaiMemoVocab | null = null;
    let originalVoc: MaiMemoVocab | null = null;
    let checkedOriginal = false;

    for (const candidate of candidates) {
      const voc = await this.client.queryVocabulary(token, candidate);
      if (candidate === original) {
        checkedOriginal = true;
        originalVoc = voc;
      }
      if (voc) {
        matched = voc;
        break;
      }
    }

    if (!matched) {
      return {
        eligible: false,
        reason: "not_in_vocab",
        original,
        targetWord: "",
        isLemmatized: false,
        originalInVocab: false,
        candidates,
      };
    }

    // If we matched a lemma different from the original, check whether the original
    // surface form is also independently in MaiMemo so the user can toggle in the UI.
    if (!checkedOriginal && candidates.includes(original)) {
      originalVoc = await this.client.queryVocabulary(token, original);
    }

    const targetSpelling = matched.spelling.trim() || candidates[0];
    return {
      eligible: true,
      original,
      targetWord: targetSpelling,
      vocId: matched.id,
      isLemmatized: targetSpelling.toLowerCase() !== original.toLowerCase(),
      originalInVocab: Boolean(originalVoc),
      originalVocId: originalVoc?.id,
      candidates,
    };
  }

  /**
   * Append a word to the target MaiMemo cloud notepad safely with debounced batch merging:
   * - Concurrent or rapid calls for the same notepad coalesce into a single GET + POST.
   * - Serialized via promise mutex so batches never overwrite each other.
   * - Always fetches the latest remote notepad right before appending.
   * - Preserves remote title, brief, tags, and status.
   */
  addWordToNotepad(
    token: string,
    notepadId: string,
    word: string,
    appendMode: AppendMode = "date_section",
    date?: Date,
    options?: AddWordOptions,
  ): Promise<AddWordResult> {
    const cleanToken = token.trim();
    const key = `${cleanToken}::${notepadId}`;

    return new Promise<AddWordResult>((resolve, reject) => {
      const currentTime = this.now();
      let bucket = this.pendingBatches.get(key);
      if (!bucket) {
        bucket = {
          token: cleanToken,
          notepadId,
          items: [],
          firstQueuedAt: currentTime,
          fireAt: Number.POSITIVE_INFINITY,
          timer: null,
        };
        this.pendingBatches.set(key, bucket);
      }

      bucket.items.push({ word, appendMode, date, resolve, reject });

      const requestedDelay = Math.max(0, options?.batchDelayMs ?? this.defaultBatchDelayMs);
      const remainingMax = Math.max(0, this.maxBatchWaitMs - (currentTime - bucket.firstQueuedAt));
      const effectiveDelay = Math.min(requestedDelay, remainingMax);
      const desiredFireAt = currentTime + effectiveDelay;

      if (effectiveDelay === 0) {
        this.flushBucket(key);
        return;
      }

      if (bucket.timer === null || desiredFireAt < bucket.fireAt) {
        if (bucket.timer !== null) {
          clearTimeout(bucket.timer);
        }
        bucket.fireAt = desiredFireAt;
        bucket.timer = setTimeout(() => {
          this.flushBucket(key);
        }, effectiveDelay);
      }
    });
  }

  /**
   * Flush all pending debounced write batches immediately and wait for completion.
   */
  async flushPendingWrites(): Promise<void> {
    const keys = Array.from(this.pendingBatches.keys());
    for (const key of keys) {
      this.flushBucket(key);
    }
    await this.writeChain;
  }

  private flushBucket(key: string): void {
    const bucket = this.pendingBatches.get(key);
    if (!bucket) return;
    this.pendingBatches.delete(key);
    if (bucket.timer !== null) {
      clearTimeout(bucket.timer);
      bucket.timer = null;
    }
    if (bucket.items.length === 0) return;

    const run = async () => {
      try {
        const latest = await this.client.getNotepad(bucket.token, bucket.notepadId);
        const existingSet = parseNotepadWords(latest.content, latest.list);
        let workingContent = latest.content;
        let anyChanged = false;

        const outcomes: Array<Omit<AddWordResult, "totalWords">> = [];

        for (const item of bucket.items) {
          const cleanWord = item.word.trim();
          const normalizedWord = normalizeNotepadEntry(cleanWord);
          if (!normalizedWord || existingSet.has(normalizedWord)) {
            outcomes.push({
              added: false,
              alreadyExisted: true,
              word: cleanWord,
            });
            continue;
          }

          const appended = appendWordToContent(
            workingContent,
            cleanWord,
            item.appendMode,
            item.date,
          );
          if (!appended.changed) {
            outcomes.push({
              added: false,
              alreadyExisted: true,
              word: cleanWord,
            });
            continue;
          }

          workingContent = appended.content;
          existingSet.add(normalizedWord);
          anyChanged = true;
          outcomes.push({
            added: true,
            alreadyExisted: false,
            word: cleanWord,
          });
        }

        if (anyChanged) {
          await this.client.updateNotepad(bucket.token, bucket.notepadId, {
            title: latest.title,
            brief: latest.brief,
            content: workingContent,
            tags: latest.tags,
            status: latest.status,
          });
        }

        this.cache = {
          notepadId: bucket.notepadId,
          token: bucket.token,
          wordSet: existingSet,
          fetchedAt: this.now(),
        };

        const totalWords = existingSet.size;
        for (let i = 0; i < bucket.items.length; i++) {
          bucket.items[i].resolve({
            ...outcomes[i],
            totalWords,
          });
        }
      } catch (err) {
        for (const item of bucket.items) {
          item.reject(err);
        }
      }
    };

    const next = this.writeChain.then(run, run);
    this.writeChain = next;
  }
}
