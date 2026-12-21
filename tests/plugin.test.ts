import { afterEach, describe, expect, it, vi } from "vitest";
import { MomoTranslatePlugin as plugin } from "../src/main";
import type { ReaderPopupEvent, ZoteroLike } from "../src/core/types";

class ElementStub {
  className = "";
  textContent = "";
  disabled = false;
  classList = { add() {}, remove() {} };
  click = () => {};
  appendChild() {}
  addEventListener(type: string, handler: () => void) {
    if (type === "click") this.click = handler;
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
  const select = (text: string) => {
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
    return nodes.find((node) => node.className === "momo-popup-action")!;
  };
  return { pad, select, openPreferences, unregister };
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

  it("drains both windows' pending lookups and writes before shutdown returns", async () => {
    const { select, pad } = await start({ autoAdd: true });
    const first = select("apple");
    const second = select("orange");
    await plugin.shutdown();
    expect(pad.content.split("\n").sort()).toEqual(["apple", "old", "orange"]);
    expect(first.textContent).toContain("已自动加入");
    expect(second.textContent).toContain("已自动加入");
  });
});
