import type {
  DictionaryMeaning,
  HttpClient,
  PluginConfig,
  SelectionKind,
  TranslationResult,
} from "../core/types";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Parse Youdao dict JSON API (`https://dict.youdao.com/jsonapi?q=...`)
 */
export function parseYoudaoJsonApi(query: string, json: unknown): TranslationResult | null {
  const root = asRecord(json);
  if (!root) return null;

  const meanings: DictionaryMeaning[] = [];
  let phonetic: string | undefined;
  let example: string | undefined;

  const ec = asRecord(root.ec);
  const ecWords = ec && Array.isArray(ec.word) ? ec.word : [];
  if (ecWords.length > 0) {
    const first = asRecord(ecWords[0]);
    if (first) {
      const us = typeof first.usphone === "string" ? first.usphone.trim() : "";
      const uk = typeof first.ukphone === "string" ? first.ukphone.trim() : "";
      if (us && uk && us !== uk) {
        phonetic = `/${us}/ (英 /${uk}/)`;
      } else if (us || uk) {
        phonetic = `/${us || uk}/`;
      }

      if (Array.isArray(first.trs)) {
        for (const trObj of first.trs) {
          const trRec = asRecord(trObj);
          const trArr = trRec && Array.isArray(trRec.tr) ? trRec.tr : [];
          for (const item of trArr) {
            const itemRec = asRecord(item);
            const lRec = itemRec ? asRecord(itemRec.l) : null;
            const iArr = lRec && Array.isArray(lRec.i) ? lRec.i : [];
            const line = iArr.filter((v): v is string => typeof v === "string").join("").trim();
            if (line) {
              const posMatch = line.match(/^([a-z]+\.)\s*(.+)$/i);
              if (posMatch) {
                meanings.push({ partOfSpeech: posMatch[1], definition: posMatch[2] });
              } else {
                meanings.push({ partOfSpeech: "", definition: line });
              }
            }
          }
        }
      }
    }
  }

  const blng = asRecord(root.blng_sents_part);
  const sentencePairs = blng && Array.isArray(blng["sentence-pair"]) ? blng["sentence-pair"] : [];
  if (sentencePairs.length > 0) {
    const pair = asRecord(sentencePairs[0]);
    if (pair && typeof pair.sentence === "string") {
      const eng = pair.sentence.trim();
      const chs = typeof pair["sentence-translation"] === "string" ? pair["sentence-translation"].trim() : "";
      if (eng) {
        example = chs ? `${eng} — ${chs}` : eng;
      }
    }
  }

  const fanyi = asRecord(root.fanyi);
  const translatedText = fanyi && typeof fanyi.tran === "string" ? fanyi.tran.trim() : undefined;

  if (meanings.length === 0 && !translatedText) {
    return null;
  }

  return {
    engine: "有道词典",
    query,
    phonetic,
    meanings: meanings.slice(0, 6),
    translatedText: meanings.length === 0 ? translatedText : undefined,
    example,
  };
}

/**
 * Parse Youdao suggest API (`https://dict.youdao.com/suggest?...`)
 */
export function parseYoudaoSuggest(query: string, json: unknown): TranslationResult | null {
  const root = asRecord(json);
  const data = root ? asRecord(root.data) : null;
  const entries = data && Array.isArray(data.entries) ? data.entries : [];
  if (entries.length === 0) return null;

  const lower = query.trim().toLowerCase();
  const exact = entries.find((e) => {
    const rec = asRecord(e);
    return rec && typeof rec.entry === "string" && rec.entry.toLowerCase() === lower;
  }) ?? entries[0];

  const rec = asRecord(exact);
  const explain = rec && typeof rec.explain === "string" ? rec.explain.trim() : "";
  if (!explain) return null;

  return {
    engine: "有道简明",
    query,
    meanings: [{ partOfSpeech: "", definition: explain }],
  };
}

/**
 * Parse Free Dictionary API (`https://api.dictionaryapi.dev/api/v2/entries/en/...`)
 */
export function parseFreeDictionary(query: string, json: unknown): TranslationResult | null {
  if (!Array.isArray(json) || json.length === 0) return null;
  const entry = asRecord(json[0]);
  if (!entry) return null;

  let phonetic: string | undefined = typeof entry.phonetic === "string" ? entry.phonetic : undefined;
  if (!phonetic && Array.isArray(entry.phonetics)) {
    for (const p of entry.phonetics) {
      const pRec = asRecord(p);
      if (pRec && typeof pRec.text === "string" && pRec.text.trim()) {
        phonetic = pRec.text.trim();
        break;
      }
    }
  }

  const meanings: DictionaryMeaning[] = [];
  let example: string | undefined;

  if (Array.isArray(entry.meanings)) {
    for (const m of entry.meanings) {
      const mRec = asRecord(m);
      if (!mRec) continue;
      const pos = typeof mRec.partOfSpeech === "string" ? mRec.partOfSpeech : "";
      const defs = Array.isArray(mRec.definitions) ? mRec.definitions : [];
      if (defs.length > 0) {
        const dRec = asRecord(defs[0]);
        if (dRec && typeof dRec.definition === "string") {
          meanings.push({ partOfSpeech: pos, definition: dRec.definition.trim() });
          if (!example && typeof dRec.example === "string" && dRec.example.trim()) {
            example = dRec.example.trim();
          }
        }
      }
    }
  }

  if (meanings.length === 0) return null;

  return {
    engine: "Free Dictionary",
    query,
    phonetic,
    meanings: meanings.slice(0, 5),
    example,
  };
}

/**
 * Parse Google Translate `client=gtx` response array.
 */
export function parseGoogleGtx(query: string, json: unknown): TranslationResult | null {
  if (!Array.isArray(json)) return null;

  const sentences = Array.isArray(json[0]) ? json[0] : [];
  const translatedParts: string[] = [];
  for (const seg of sentences) {
    if (Array.isArray(seg) && typeof seg[0] === "string") {
      translatedParts.push(seg[0]);
    }
  }
  const translatedText = translatedParts.join("").trim();

  const meanings: DictionaryMeaning[] = [];
  if (Array.isArray(json[1])) {
    for (const dictBlock of json[1]) {
      if (!Array.isArray(dictBlock)) continue;
      const pos = typeof dictBlock[0] === "string" ? dictBlock[0] : "";
      const terms = Array.isArray(dictBlock[1])
        ? dictBlock[1].filter((t): t is string => typeof t === "string").slice(0, 4)
        : [];
      if (terms.length > 0) {
        meanings.push({ partOfSpeech: pos, definition: terms.join("；") });
      }
    }
  }

  if (!translatedText && meanings.length === 0) return null;

  return {
    engine: "Google 翻译",
    query,
    meanings,
    translatedText: translatedText || undefined,
  };
}

/**
 * Unified translation & dictionary service with 200-entry LRU cache.
 */
export class TranslatorService {
  private readonly http: HttpClient;
  private readonly cache = new Map<string, TranslationResult>();
  private readonly pending = new Map<string, Promise<TranslationResult>>();
  private readonly maxCacheSize = 200;

  constructor(http: HttpClient) {
    this.http = http;
  }

  clearCache(): void {
    this.cache.clear();
    this.pending.clear();
  }

  private getCacheKey(text: string, kind: SelectionKind, config: PluginConfig): string {
    const { translateEngine, openaiBaseUrl, openaiModel, deeplUseFreeEndpoint } = config;
    const endpoint = translateEngine === "openai" ? [openaiBaseUrl, openaiModel] : translateEngine === "deepl" && deeplUseFreeEndpoint;
    return JSON.stringify([translateEngine, endpoint, kind, text]);
  }

  private setCache(key: string, value: TranslationResult): void {
    if (this.cache.has(key)) {
      this.cache.delete(key);
    } else if (this.cache.size >= this.maxCacheSize) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(key, value);
  }

  private getCache(key: string): TranslationResult | undefined {
    const hit = this.cache.get(key);
    if (!hit) return undefined;
    // Refresh LRU order
    this.cache.delete(key);
    this.cache.set(key, hit);
    return hit;
  }

  async translate(
    text: string,
    kind: SelectionKind,
    config: PluginConfig,
  ): Promise<TranslationResult> {
    const query = text.trim();
    if (!query) {
      throw new Error("未选中有效文本。");
    }

    const cacheKey = this.getCacheKey(query, kind, config);
    const cached = this.getCache(cacheKey);
    if (cached) {
      return cached;
    }

    const inFlight = this.pending.get(cacheKey);
    if (inFlight) return inFlight;
    const request = config.translateEngine === "openai"
      ? this.translateWithOpenAI(query, kind, config)
      : config.translateEngine === "deepl"
        ? this.translateWithDeepL(query, config)
        : this.translateWithFreeChain(query, kind);
    this.pending.set(cacheKey, request);
    try {
      const result = await request;
      if (this.pending.get(cacheKey) === request) this.setCache(cacheKey, result);
      return result;
    } finally {
      if (this.pending.get(cacheKey) === request) this.pending.delete(cacheKey);
    }
  }

  private async translateWithFreeChain(
    query: string,
    kind: SelectionKind,
  ): Promise<TranslationResult> {
    const encoded = encodeURIComponent(query);
    // Cap the sequential chain at 10 s even on unstable networks.
    const deadline = Date.now() + 10_000;
    const get = (url: string, limit: number) => {
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error("翻译超时");
      return this.http.request({ method: "GET", url, timeoutMs: Math.min(limit, remaining) });
    };

    if (kind === "word") {
      // 1. Youdao JSON API (best Chinese meanings + phonetics + example)
      try {
        const res = await get(`https://dict.youdao.com/jsonapi?q=${encoded}`, 2000);
        if (res.status >= 200 && res.status < 300) {
          const parsed = parseYoudaoJsonApi(query, res.json);
          if (parsed) return parsed;
        }
      } catch {
        // Fallback to next provider
      }

      // 2. Youdao Suggest API
      try {
        const res = await get(`https://dict.youdao.com/suggest?num=3&ver=3.0&doctype=json&cache=false&le=en&q=${encoded}`, 2000);
        if (res.status >= 200 && res.status < 300) {
          const parsed = parseYoudaoSuggest(query, res.json);
          if (parsed) return parsed;
        }
      } catch {
        // Fallback to next provider
      }

      // 3. Free Dictionary API (English definitions + phonetics)
      try {
        const res = await get(`https://api.dictionaryapi.dev/api/v2/entries/en/${encoded}`, 2000);
        if (res.status >= 200 && res.status < 300) {
          const parsed = parseFreeDictionary(query, res.json);
          if (parsed) return parsed;
        }
      } catch {
        // Fallback to next provider
      }
    }

    // Phrase / sentence (or word fallback): Google Translate gtx
    try {
      const res = await get(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&dt=bd&q=${encoded}`, 4000);
      if (res.status >= 200 && res.status < 300) {
        const parsed = parseGoogleGtx(query, res.json);
        if (parsed) return parsed;
      }
    } catch {
      // Fallback to MyMemory
    }

    // Final fallback: MyMemory
    try {
      const res = await get(`https://api.mymemory.translated.net/get?q=${encoded}&langpair=en|zh-CN`, 4000);
      const root = asRecord(res.json);
      const data = root ? asRecord(root.responseData) : null;
      const translatedText = data && typeof data.translatedText === "string"
        ? data.translatedText.trim()
        : "";
      if (res.status >= 200 && res.status < 300 && translatedText) {
        return {
          engine: "MyMemory",
          query,
          meanings: [],
          translatedText,
        };
      }
    } catch {
      // All fallbacks exhausted
    }

    throw new Error("所有免费翻译/词典接口均暂时不可用，请检查网络或在设置中配置 OpenAI / DeepL。");
  }

  private async translateWithOpenAI(
    query: string,
    kind: SelectionKind,
    config: PluginConfig,
  ): Promise<TranslationResult> {
    const apiKey = config.openaiApiKey.trim();
    const baseUrl = config.openaiBaseUrl.trim().replace(/\/+$/, "") || "https://api.openai.com/v1";
    const model = config.openaiModel.trim() || "gpt-4o-mini";
    if (!apiKey) {
      throw new Error("尚未配置 OpenAI 兼容接口的 API Key。");
    }

    const systemPrompt =
      kind !== "sentence"
        ? "你是学术英语词典助手。请简洁输出该英文词或短语的音标（如有）、常见词性与学术中文释义，不超过 4 行，不要多余寒暄。"
        : "你是学术论文翻译助手。请将用户给出的英文准确、自然地翻译为简体中文，只输出译文。";

    const res = await this.http.request({
      method: "POST",
      url: `${baseUrl}/chat/completions`,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: query },
        ],
      }),
      timeoutMs: 18_000,
    });

    if (res.status < 200 || res.status >= 300) {
      const root = asRecord(res.json);
      const errObj = root ? asRecord(root.error) : null;
      const errMsg = errObj && typeof errObj.message === "string" ? errObj.message : `HTTP ${res.status}`;
      throw new Error(`OpenAI 接口调用失败：${errMsg}`);
    }

    const root = asRecord(res.json);
    const choices = root && Array.isArray(root.choices) ? root.choices : [];
    const first = choices.length > 0 ? asRecord(choices[0]) : null;
    const message = first ? asRecord(first.message) : null;
    const content = message && typeof message.content === "string" ? message.content.trim() : "";
    if (!content) {
      throw new Error("OpenAI 接口返回内容为空。");
    }

    return {
      engine: model,
      query,
      meanings: [],
      translatedText: content,
    };
  }

  private async translateWithDeepL(
    query: string,
    config: PluginConfig,
  ): Promise<TranslationResult> {
    const apiKey = config.deeplApiKey.trim();
    if (!apiKey) {
      throw new Error("尚未配置 DeepL API Key。");
    }

    const endpoint = config.deeplUseFreeEndpoint
      ? "https://api-free.deepl.com/v2/translate"
      : "https://api.deepl.com/v2/translate";

    const res = await this.http.request({
      method: "POST",
      url: endpoint,
      headers: {
        "Content-Type": "application/json",
        Authorization: `DeepL-Auth-Key ${apiKey}`,
      },
      body: JSON.stringify({
        text: [query],
        target_lang: "ZH",
      }),
      timeoutMs: 12_000,
    });

    if (res.status < 200 || res.status >= 300) {
      throw new Error(`DeepL 接口调用失败（HTTP ${res.status}）。`);
    }

    const root = asRecord(res.json);
    const translations = root && Array.isArray(root.translations) ? root.translations : [];
    const first = translations.length > 0 ? asRecord(translations[0]) : null;
    const text = first && typeof first.text === "string" ? first.text.trim() : "";
    if (!text) {
      throw new Error("DeepL 返回内容为空。");
    }

    return {
      engine: "DeepL",
      query,
      meanings: [],
      translatedText: text,
    };
  }
}
