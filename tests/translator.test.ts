import { describe, expect, it } from "vitest";
import type { HttpClient, HttpRequestOptions, HttpResponse, PluginConfig } from "../src/core/types";
import {
  parseFreeDictionary,
  parseGoogleGtx,
  parseYoudaoJsonApi,
  TranslatorService,
} from "../src/services/translator";
import { DEFAULT_CONFIG } from "../src/utils/prefs";

function makeConfig(overrides: Partial<PluginConfig> = {}): PluginConfig {
  return { ...DEFAULT_CONFIG, ...overrides };
}

describe("Translation response parsers", () => {
  it("parses Youdao JSON API response", () => {
    const sample = {
      ec: {
        word: [
          {
            usphone: "ɪˈfemərəl",
            ukphone: "ɪˈfemərəl",
            trs: [
              { tr: [{ l: { i: ["adj. 短暂的；朝生暮死的"] } }] },
              { tr: [{ l: { i: ["n. 短生植物"] } }] },
            ],
          },
        ],
      },
      blng_sents_part: {
        "sentence-pair": [
          {
            sentence: "Fashion is ephemeral.",
            "sentence-translation": "时尚是短暂的。",
          },
        ],
      },
    };
    const parsed = parseYoudaoJsonApi("ephemeral", sample);
    expect(parsed).toMatchObject({
      engine: "有道词典",
      phonetic: "/ɪˈfemərəl/",
      example: "Fashion is ephemeral. — 时尚是短暂的。",
    });
    expect(parsed?.meanings).toHaveLength(2);
    expect(parsed?.meanings[0]).toEqual({ partOfSpeech: "adj.", definition: "短暂的；朝生暮死的" });
  });

  it("parses Free Dictionary API response", () => {
    const sample = [
      {
        phonetic: "/hɪˈmɪrə/",
        meanings: [
          {
            partOfSpeech: "noun",
            definitions: [
              {
                definition: "Something very short-lived.",
                example: "An ephemeral trend.",
              },
            ],
          },
        ],
      },
    ];
    const parsed = parseFreeDictionary("ephemeral", sample);
    expect(parsed?.engine).toBe("Free Dictionary");
    expect(parsed?.meanings[0].definition).toBe("Something very short-lived.");
    expect(parsed?.example).toBe("An ephemeral trend.");
  });

  it("parses Google gtx response", () => {
    const sample = [
      [
        ["你好", "Hello", null, null, 1],
        ["世界", " world", null, null, 1],
      ],
      [["noun", ["世界", "地球"]]],
    ];
    const parsed = parseGoogleGtx("Hello world", sample);
    expect(parsed?.engine).toBe("Google 翻译");
    expect(parsed?.translatedText).toBe("你好世界");
    expect(parsed?.meanings[0]).toEqual({ partOfSpeech: "noun", definition: "世界；地球" });
  });
});

describe("TranslatorService", () => {
  it("falls back through Youdao -> FreeDict -> Google gtx for words and caches result", async () => {
    const calls: HttpRequestOptions[] = [];
    const http: HttpClient = {
      async request(opts): Promise<HttpResponse> {
        calls.push(opts);
        if (opts.url.includes("dict.youdao.com")) {
          return { status: 500, text: "", json: null };
        }
        if (opts.url.includes("dictionaryapi.dev")) {
          return {
            status: 200,
            text: "",
            json: [
              {
                phonetic: "/test/",
                meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "a trial" }] }],
              },
            ],
          };
        }
        return { status: 404, text: "", json: null };
      },
    };

    const service = new TranslatorService(http);
    const first = await service.translate("test", "word", makeConfig());
    const second = await service.translate(" test ", "word", makeConfig());
    expect(first.engine).toBe("Free Dictionary");
    expect(second).toEqual(first);
    // Youdao jsonapi + Youdao suggest + FreeDict = 3 calls; second query served from LRU cache
    expect(calls).toHaveLength(3);
  });

  it("keeps case-sensitive translations separate", async () => {
    const service = new TranslatorService({
      async request(opts) {
        const word = JSON.parse(opts.body!).text[0];
        return { status: 200, text: "", json: { translations: [{ text: word === "US" ? "美国" : "我们" }] } };
      },
    });
    const config = makeConfig({ translateEngine: "deepl", deeplApiKey: "mock" });
    expect((await service.translate("US", "word", config)).translatedText).toBe("美国");
    expect((await service.translate("us", "word", config)).translatedText).toBe("我们");
  });

  it("calls OpenAI-compatible chat completions endpoint with bearer key", async () => {
    let captured: HttpRequestOptions | null = null;
    const http: HttpClient = {
      async request(opts) {
        captured = opts;
        return {
          status: 200,
          text: "",
          json: {
            choices: [{ message: { content: "该模型在多个基准测试上取得了最优性能。" } }],
          },
        };
      },
    };

    const service = new TranslatorService(http);
    const res = await service.translate(
      "The model achieves state-of-the-art performance.",
      "sentence",
      makeConfig({
        translateEngine: "openai",
        openaiBaseUrl: "https://api.example.com/v1/",
        openaiApiKey: "fake-openai-key",
        openaiModel: "deepseek-chat",
      }),
    );

    expect(res.engine).toBe("deepseek-chat");
    expect(res.translatedText).toContain("最优性能");
    expect(captured!.url).toBe("https://api.example.com/v1/chat/completions");
    expect(captured!.headers?.Authorization).toBe("Bearer fake-openai-key");
  });

  it("calls DeepL Free/Pro endpoint properly", async () => {
    let captured: HttpRequestOptions | null = null;
    const http: HttpClient = {
      async request(opts) {
        captured = opts;
        return {
          status: 200,
          text: "",
          json: { translations: [{ text: "梯度下降" }] },
        };
      },
    };

    const service = new TranslatorService(http);
    const res = await service.translate(
      "gradient descent",
      "phrase",
      makeConfig({
        translateEngine: "deepl",
        deeplApiKey: "fake-deepl-key",
        deeplUseFreeEndpoint: true,
      }),
    );

    expect(res.engine).toBe("DeepL");
    expect(res.translatedText).toBe("梯度下降");
    expect(captured!.url).toBe("https://api-free.deepl.com/v2/translate");
    expect(captured!.headers?.Authorization).toBe("DeepL-Auth-Key fake-deepl-key");
  });
});

describe("concurrent translation", () => {
  it("shares in-flight requests, allows retries, and does not cache failures", async () => {
    let calls = 0;
    const service = new TranslatorService({ async request() {
      calls++;
      if (calls === 1) throw new Error("offline");
      return { status: 200, text: "", json: { translations: [{ text: "声呐" }] } };
    } });
    const lookup = () => service.translate("sonar", "word", makeConfig({ translateEngine: "deepl", deeplApiKey: "test" }));
    const first = await Promise.allSettled([lookup(), lookup()]);
    expect(first.map(r => r.status)).toEqual(["rejected", "rejected"]);
    expect(calls).toBe(1);
    expect((await lookup()).translatedText).toBe("声呐");
    await lookup();
    expect(calls).toBe(2);
  });
});
