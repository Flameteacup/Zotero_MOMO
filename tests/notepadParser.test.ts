import { describe, expect, it } from "vitest";
import {
  appendWordToContent,
  formatDateHeader,
  parseNotepadWords,
} from "../src/core/notepadParser";

describe("formatDateHeader", () => {
  it("formats local date as #YYYY-MM-DD", () => {
    const d = new Date(2026, 4, 7); // May 7, 2026
    expect(formatDateHeader(d)).toBe("#2026-05-07");
  });
});

describe("parseNotepadWords", () => {
  it("skips chapter headers and blank lines and lowercases entries", () => {
    const content = [
      "#2026-12-20",
      "Ephemeral",
      "",
      "  Ubiquitous  ",
      "#2026-12-21",
      "paradigm, heuristic; stochastic",
    ].join("\n");

    const set = parseNotepadWords(content, ["ExtraWord"]);
    expect(set.has("ephemeral")).toBe(true);
    expect(set.has("ubiquitous")).toBe(true);
    expect(set.has("paradigm")).toBe(true);
    expect(set.has("heuristic")).toBe(true);
    expect(set.has("stochastic")).toBe(true);
    expect(set.has("extraword")).toBe(true);
    expect(set.has("#2026-12-20")).toBe(false);
    expect(set.size).toBe(6);
  });
});

describe("appendWordToContent", () => {
  const day1 = new Date(2026, 11, 20);
  const day2 = new Date(2026, 11, 21);

  it("creates date section header on empty content", () => {
    const res = appendWordToContent("", "ephemeral", "date_section", day2);
    expect(res.changed).toBe(true);
    expect(res.content).toBe("#2026-12-21\nephemeral");
  });

  it("reuses existing today section header without duplicating it", () => {
    const existing = "#2026-12-20\nalpha\n\n#2026-12-21\nbeta";
    const res = appendWordToContent(existing, "gamma", "date_section", day2);
    expect(res.changed).toBe(true);
    expect(res.content).toBe("#2026-12-20\nalpha\n\n#2026-12-21\nbeta\ngamma");
  });

  it("creates a new date header when date advances", () => {
    const existing = "#2026-12-20\nalpha";
    const res = appendWordToContent(existing, "beta", "date_section", day2);
    expect(res.changed).toBe(true);
    expect(res.content).toBe("#2026-12-20\nalpha\n\n#2026-12-21\nbeta");
    // Using day1 header directly after day2 header creates a new section
    const res2 = appendWordToContent(res.content, "delta", "date_section", day1);
    expect(res2.changed).toBe(true);
    expect(res2.content).toContain("#2026-12-20\ndelta");
  });

  it("is strictly idempotent (case-insensitive duplicate check)", () => {
    const existing = "#2026-12-21\nEphemeral";
    const res = appendWordToContent(existing, "ephemeral", "date_section", day2);
    expect(res.changed).toBe(false);
    expect(res.content).toBe(existing);
  });

  it("supports flat append mode", () => {
    expect(appendWordToContent("", "alpha", "flat", day2)).toEqual({
      changed: true,
      content: "alpha",
    });
    expect(appendWordToContent("alpha", "beta", "flat", day2)).toEqual({
      changed: true,
      content: "alpha\nbeta",
    });
  });
});
