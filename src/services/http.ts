import type { HttpClient, HttpRequestOptions, HttpResponse, ZoteroLike } from "../core/types";

function safeJsonParse(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Zotero 7–10 HTTP client wrapper using `Zotero.HTTP.request`.
 * Always passes `successCodes: false` so non-2xx responses (401/404/429) can be
 * inspected and converted into friendly messages.
 */
export class ZoteroHttpClient implements HttpClient {
  private readonly zotero: ZoteroLike;

  constructor(zotero: ZoteroLike) {
    this.zotero = zotero;
  }

  async request(options: HttpRequestOptions): Promise<HttpResponse> {
    const xhr = await this.zotero.HTTP.request(options.method, options.url, {
      headers: options.headers,
      body: options.body,
      timeout: options.timeoutMs ?? 12000,
      successCodes: false,
    });
    const text = typeof xhr.responseText === "string" ? xhr.responseText : "";
    const json = xhr.response !== undefined && typeof xhr.response === "object"
      ? xhr.response
      : safeJsonParse(text);
    return {
      status: xhr.status,
      text,
      json,
    };
  }
}
