import { describe, expect, it } from "vitest";
import {
  classifySelection,
  cleanSelectedText,
  generateLemmaCandidates,
} from "../src/core/lemmatizer";

describe("cleanSelectedText", () => {
  it("repairs PDF line-break hyphenation", () => {
    expect(cleanSelectedText("algo-\nrithm")).toBe("algorithm");
    expect(cleanSelectedText("optimiza- \r\n tion.")).toBe("optimization");
  });

  it("removes surrounding quotes, punctuation, and trailing citations", () => {
    expect(cleanSelectedText('"ephemeral,"')).toBe("ephemeral");
    expect(cleanSelectedText("(robustness)[12]")).toBe("robustness");
    expect(cleanSelectedText("hypothesis [1, 2];")).toBe("hypothesis");
  });

  it("handles empty and whitespace-only strings", () => {
    expect(cleanSelectedText("   \n\t  ")).toBe("");
  });
});

describe("classifySelection", () => {
  it("classifies single English words and strips possessive 's", () => {
    expect(classifySelection("ephemeral")).toMatchObject({
      kind: "word",
      normalized: "ephemeral",
      wordCount: 1,
    });
    expect(classifySelection("Einstein’s")).toMatchObject({
      kind: "word",
      normalized: "einstein",
      wordCount: 1,
    });
    expect(classifySelection("state-of-the-art")).toMatchObject({
      kind: "word",
      normalized: "state-of-the-art",
      wordCount: 1,
    });
  });

  it("classifies short phrases (2-4 words)", () => {
    expect(classifySelection("gradient descent")).toMatchObject({
      kind: "phrase",
      normalized: "gradient descent",
      wordCount: 2,
    });
    expect(classifySelection("in terms of")).toMatchObject({
      kind: "phrase",
      normalized: "in terms of",
      wordCount: 3,
    });
  });

  it("classifies long text or formulas as sentence", () => {
    expect(
      classifySelection("This paper introduces a novel transformer architecture for vision tasks."),
    ).toMatchObject({ kind: "sentence" });
    expect(classifySelection("E = mc^2")).toMatchObject({ kind: "sentence" });
    expect(classifySelection("12345")).toMatchObject({ kind: "sentence" });
    expect(classifySelection("   ")).toMatchObject({ kind: "empty" });
  });
});

describe("generateLemmaCandidates", () => {
  it("maps high-frequency academic Greek/Latin plurals accurately", () => {
    expect(generateLemmaCandidates("analyses")[0]).toBe("analysis");
    expect(generateLemmaCandidates("criteria")[0]).toBe("criterion");
    expect(generateLemmaCandidates("phenomena")[0]).toBe("phenomenon");
    expect(generateLemmaCandidates("matrices")[0]).toBe("matrix");
    expect(generateLemmaCandidates("indices")[0]).toBe("index");
    expect(generateLemmaCandidates("hypotheses")[0]).toBe("hypothesis");
    expect(generateLemmaCandidates("vertices")[0]).toBe("vertex");
    expect(generateLemmaCandidates("spectra")[0]).toBe("spectrum");
  });

  it("handles irregular verbs and nouns", () => {
    expect(generateLemmaCandidates("studied")[0]).toBe("study");
    expect(generateLemmaCandidates("written")[0]).toBe("write");
    expect(generateLemmaCandidates("children")[0]).toBe("child");
    expect(generateLemmaCandidates("better")[0]).toBe("good");
    expect(generateLemmaCandidates("lying")[0]).toBe("lie");
  });

  it("protects base words from naive suffix stripping", () => {
    expect(generateLemmaCandidates("series")).toEqual(["series"]);
    expect(generateLemmaCandidates("species")).toEqual(["species"]);
    expect(generateLemmaCandidates("analysis")).toEqual(["analysis"]);
    expect(generateLemmaCandidates("basis")).toEqual(["basis"]);
    expect(generateLemmaCandidates("process")).toEqual(["process"]);
    expect(generateLemmaCandidates("focus")).toEqual(["focus"]);
    expect(generateLemmaCandidates("bias")).toEqual(["bias"]);
    expect(generateLemmaCandidates("status")).toEqual(["status"]);
    expect(generateLemmaCandidates("statistics")).toEqual(["statistics"]);
    expect(generateLemmaCandidates("embedding")).toEqual(["embedding"]);
  });

  it.each([
    ["walked", "walk"], ["learning", "learn"], ["trained", "train"],
    ["constructor", "constructor"], ["used", "use"], ["making", "make"],
    ["studying", "study"], ["processed", "process"], ["controlled", "control"],
    ["called", "call"], ["running", "run"], ["rolling", "roll"],
  ])("prefers %s's likely lemma without vocabulary lookup", (word, expected) => {
    expect(generateLemmaCandidates(word)[0]).toBe(expected);
  });

  it("generates regular inflection candidates including doubled consonants", () => {
    expect(generateLemmaCandidates("running")).toContain("run");
    expect(generateLemmaCandidates("stopped")).toContain("stop");
    expect(generateLemmaCandidates("models")).toContain("model");
    expect(generateLemmaCandidates("optimizing")).toContain("optimize");
    expect(generateLemmaCandidates("categories")).toContain("category");
    expect(generateLemmaCandidates("larger")).toContain("large");
    expect(generateLemmaCandidates("fastest")).toContain("fast");
    // Always retains original surface form at the end
    const cands = generateLemmaCandidates("running");
    expect(cands[cands.length - 1]).toBe("running");
  });
});

describe("academic selections", () => {
  it.each(["3D", "CO₂", "R²", "α-synuclein", "3D sonar", "time of flight mass spectrometry"])(
    "retains %s for manual local collection", text => {
      expect(classifySelection(text)).toMatchObject({ kind: "term", cleaned: text });
    },
  );
  it.each(["Fig. 2", "p < 0.05", "We study the following problem", "12345", "E = mc^2"])(
    "excludes %s from collection", text => expect(classifySelection(text).kind).toBe("sentence"),
  );
  it.each(["laser", "classifier", "receiver", "transformer", "forest", "MBES", "LiDAR"])(
    "protects %s from suffix stripping", text => {
      expect(generateLemmaCandidates(text)).toEqual([text.toLowerCase()]);
    },
  );
  it("preserves hyphenated compounds, regular plurals and comparatives", () => {
    expect(cleanSelectedText("state-\nof-the-art")).toBe("state-of-the-art");
    expect(generateLemmaCandidates("waves")[0]).toBe("wave");
    expect(generateLemmaCandidates("easier")[0]).toBe("easy");
    expect(generateLemmaCandidates("biggest")[0]).toBe("big");
  });
});
