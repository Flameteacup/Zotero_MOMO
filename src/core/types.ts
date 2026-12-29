export interface HttpRequestOptions {
  method: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

export interface HttpResponse {
  status: number;
  text: string;
  json: unknown;
}

export interface HttpClient {
  request(options: HttpRequestOptions): Promise<HttpResponse>;
}

export type AppendMode = "date_section" | "flat";
export type TranslateEngine = "free" | "openai" | "deepl";
export type TranslateMode = "all" | "word_only";

export interface PluginConfig {
  maimemoToken: string;
  notepadId: string;
  notepadTitle: string;
  autoAdd: boolean;
  autoSaveGlossary: boolean;
  speechAccent: "en-US" | "en-GB";
  autoSpeak: boolean;
  popupExpanded: boolean;
  popupFontSize: number;
  popupWidth: number;
  enableLemmatize: boolean;
  verifyInVocab: boolean;
  appendMode: AppendMode;
  translateEngine: TranslateEngine;
  translateMode: TranslateMode;
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  deeplApiKey: string;
  deeplUseFreeEndpoint: boolean;
}

export type SelectionKind = "word" | "phrase" | "term" | "sentence" | "empty";

export interface CleanedSelection {
  raw: string;
  cleaned: string;
  normalized: string;
  kind: SelectionKind;
  wordCount: number;
}

export interface MaiMemoNotepad {
  id: string;
  title: string;
  brief: string;
  content: string;
  tags: string[];
  status: "PUBLISHED" | "UNPUBLISHED" | "DELETED" | string;
  list?: string[];
  updatedTime?: string;
}

export interface MaiMemoVocab {
  id: string;
  spelling: string;
}

export interface ResolvedWord {
  eligible: boolean;
  reason?: "sentence" | "empty" | "not_in_vocab";
  original: string;
  /** Primary word to write to MaiMemo (typically the lemma if matched). */
  targetWord: string;
  vocId?: string;
  /** True if targetWord differs from original. */
  isLemmatized: boolean;
  /** True if the exact original surface form is also present in MaiMemo vocabulary. */
  originalInVocab: boolean;
  originalVocId?: string;
  /** All candidates tried during resolution. */
  candidates: string[];
}

export interface DictionaryMeaning {
  partOfSpeech: string;
  definition: string;
}

export interface TranslationResult {
  engine: string;
  query: string;
  phonetic?: string;
  meanings: DictionaryMeaning[];
  translatedText?: string;
  example?: string;
}

export interface GlossaryEntry {
  key: string;
  term: string;
  phonetic?: string;
  definition: string;
  example?: string;
  engine?: string;
  sourceTitle?: string;
  category?: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GlossaryUpsertInput {
  term: string;
  phonetic?: string;
  definition: string;
  example?: string;
  engine?: string;
  sourceTitle?: string;
  category?: string;
  note?: string;
  now?: Date;
}

export type GlossaryExportFormat = "markdown" | "anki_tsv" | "csv";

export type WordSyncState =
  | "idle"
  | "unconfigured"
  | "checking"
  | "not_in_vocab"
  | "already_in_notepad"
  | "ready"
  | "adding"
  | "added"
  | "auto_added"
  | "check_error"
  | "error";

export interface ReaderPopupEvent {
  reader?: unknown;
  doc: Document;
  params?: {
    text?: string;
    annotation?: {
      text?: string;
      [key: string]: unknown;
    };
    [key: string]: unknown;
  };
  append: (node: Node | string) => void;
}

export interface ZoteroLike {
  Prefs: {
    get(pref: string, global?: boolean): unknown;
    set(pref: string, value: unknown, global?: boolean): void;
  };
  HTTP: {
    request(
      method: string,
      url: string,
      options?: {
        headers?: Record<string, string>;
        body?: string;
        timeout?: number;
        successCodes?: number[] | false;
        responseType?: string;
      },
    ): Promise<{
      status: number;
      responseText: string;
      response?: unknown;
    }>;
  };
  Reader: {
    registerEventListener(
      type: string,
      callback: (event: ReaderPopupEvent) => void,
      pluginID: string,
    ): void;
    unregisterEventListener(
      type: string,
      callback: (event: ReaderPopupEvent) => void,
      pluginID?: string,
    ): void;
  };
  PreferencePanes: {
    register(options: {
      pluginID: string;
      src: string;
      scripts?: string[];
      stylesheets?: string[];
      label: string;
      image?: string;
    }): Promise<string> | string;
    unregister?(paneID: string): void;
  };
  Utilities: {
    Internal: {
      openPreferences(paneID?: string): void;
      copyTextToClipboard?(text: string): void;
    };
  };
  DataDirectory?: {
    dir: string;
  };
  Items?: {
    get(id: number): {
      isAttachment?: () => boolean;
      parentID?: number | false;
      getField?: (field: string) => string;
    } | false | undefined;
  };
  File?: {
    putContentsAsync(path: string, data: string): Promise<void>;
  };
  logError?: (err: unknown) => void;
  debug?: (msg: string) => void;
  MomoTranslate?: {
    pluginID: string;
    getManager(): unknown;
    getTranslator(): unknown;
    getGlossary(): unknown;
    openPreferences(): void;
  };
}
