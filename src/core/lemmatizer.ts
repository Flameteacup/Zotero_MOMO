import type { CleanedSelection, SelectionKind } from "./types";

/**
 * Words that must keep their exact surface form as the top candidate
 * (prevent naive stripping of trailing -s, -ed, -ing, -er, -est).
 */
export const PROTECTED_WORDS: ReadonlySet<string> = new Set([
  // -is / -us / -os / -as academic nouns
  "analysis",
  "basis",
  "thesis",
  "hypothesis",
  "diagnosis",
  "synthesis",
  "crisis",
  "oasis",
  "axis",
  "ellipsis",
  "parenthesis",
  "emphasis",
  "status",
  "corpus",
  "campus",
  "focus",
  "locus",
  "modulus",
  "nucleus",
  "radius",
  "stimulus",
  "fungus",
  "syllabus",
  "consensus",
  "apparatus",
  "genus",
  "virus",
  "sinus",
  "bonus",
  "minus",
  "plus",
  "thus",
  "bus",
  "gas",
  "bias",
  "chaos",
  "canvas",
  "atlas",
  "lens",
  "series",
  "species",
  "means",
  "news",
  "works",
  "data",
  "media",
  // -ss endings
  "process",
  "address",
  "access",
  "success",
  "excess",
  "progress",
  "regress",
  "stress",
  "loss",
  "mass",
  "class",
  "glass",
  "pass",
  "cross",
  "boss",
  "press",
  "miss",
  "kiss",
  "assess",
  "express",
  "compress",
  "suppress",
  "depress",
  "possess",
  "witness",
  "fitness",
  "robustness",
  "brightness",
  "darkness",
  "thickness",
  "stiffness",
  "weakness",
  "awareness",
  "effectiveness",
  // -ics disciplines
  "ethics",
  "physics",
  "mathematics",
  "statistics",
  "dynamics",
  "economics",
  "linguistics",
  "genetics",
  "optics",
  "acoustics",
  "mechanics",
  "politics",
  "electronics",
  "robotics",
  "kinetics",
  "thermodynamics",
  "semantics",
  "pragmatics",
  "metrics",
  // short words / function words
  "yes",
  "this",
  "his",
  "its",
  "as",
  "is",
  "us",
  "has",
  "was",
  "towards",
  "besides",
  "perhaps",
  "always",
  "sometimes",
  "across",
  "whereas",
  "via",
  // common base words ending in -ed / -ing / -er
  "bed",
  "red",
  "shed",
  "speed",
  "seed",
  "feed",
  "need",
  "indeed",
  "exceed",
  "proceed",
  "succeed",
  "breed",
  "bleed",
  "ring",
  "sing",
  "bring",
  "king",
  "wing",
  "thing",
  "string",
  "spring",
  "swing",
  "sling",
  "sting",
  "cling",
  "fling",
  "embedding",
  "overfitting",
  "underfitting",
  "benchmarking",
  "clustering",
  "filtering",
  "scattering",
  "sampling",
  "scaling",
  "order",
  "other",
  "another",
  "under",
  "over",
  "after",
  "later",
  "water",
  "paper",
  "layer",
  "number",
  "member",
  "center",
  "master",
  "cluster",
  "filter",
  "matter",
  "letter",
  "power",
  "lower",
  "upper",
  "inner",
  "outer",
  "either",
  "neither",
  "whether",
  "rather",
  "server",
  "solver",
  "sensor",
  "vector",
  "tensor",
  "factor",
  "sector",
  "buffer",
  "header",
  "footer",
  "folder",
  "border",
  "render",
  "transfer",
  "parameter",
  "hyperparameter",
  "character",
  "interest",
  "forest",
  "request",
  "suggest",
  "contest",
  "manifest",
  "invest",
  "digest",
  "protest",
  "arrest",
  "harvest",
  "honest",
  "modest",
  "latest",
]);

/**
 * Irregular verbs, adjectives, nouns, and high-frequency academic Latin/Greek plurals.
 */
export const IRREGULAR_MAP: Readonly<Record<string, string>> = {
  // Academic Latin / Greek plurals & variants
  analyses: "analysis",
  bases: "basis",
  theses: "thesis",
  hypotheses: "hypothesis",
  diagnoses: "diagnosis",
  syntheses: "synthesis",
  crises: "crisis",
  oases: "oasis",
  axes: "axis",
  ellipses: "ellipsis",
  parentheses: "parenthesis",
  emphases: "emphasis",
  criteria: "criterion",
  phenomena: "phenomenon",
  automata: "automaton",
  polyhedra: "polyhedron",
  matrices: "matrix",
  indices: "index",
  appendices: "appendix",
  vertices: "vertex",
  vortices: "vortex",
  cortices: "cortex",
  apices: "apex",
  helices: "helix",
  radices: "radix",
  spectra: "spectrum",
  strata: "stratum",
  curricula: "curriculum",
  memoranda: "memorandum",
  errata: "erratum",
  addenda: "addendum",
  quanta: "quantum",
  bacteria: "bacterium",
  symposia: "symposium",
  equilibria: "equilibrium",
  compendia: "compendium",
  stimuli: "stimulus",
  fungi: "fungus",
  nuclei: "nucleus",
  radii: "radius",
  loci: "locus",
  moduli: "modulus",
  alumni: "alumnus",
  syllabi: "syllabus",
  cacti: "cactus",
  focuses: "focus",
  foci: "focus",
  corpora: "corpus",
  genera: "genus",
  formulae: "formula",
  antennae: "antenna",
  larvae: "larva",
  vertebrae: "vertebra",
  nebulae: "nebula",
  alumnae: "alumna",
  lemmata: "lemma",
  schemata: "schema",
  stigmata: "stigma",
  optima: "optimum",
  maxima: "maximum",
  minima: "minimum",
  extrema: "extremum",
  // Common irregular nouns
  children: "child",
  men: "man",
  women: "woman",
  people: "person",
  mice: "mouse",
  lice: "louse",
  feet: "foot",
  teeth: "tooth",
  geese: "goose",
  oxen: "ox",
  leaves: "leaf",
  lives: "life",
  knives: "knife",
  wives: "wife",
  wolves: "wolf",
  shelves: "shelf",
  halves: "half",
  selves: "self",
  thieves: "thief",
  calves: "calf",
  loaves: "loaf",
  sheaves: "sheaf",
  elves: "elf",
  scarves: "scarf",
  // Irregular comparatives & superlatives
  better: "good",
  best: "good",
  worse: "bad",
  worst: "bad",
  further: "far",
  furthest: "far",
  farther: "far",
  farthest: "far",
  elder: "old",
  eldest: "old",
  less: "little",
  least: "little",
  more: "much",
  most: "much",
  // Irregular verbs
  am: "be",
  is: "be",
  are: "be",
  was: "be",
  were: "be",
  been: "be",
  being: "be",
  has: "have",
  had: "have",
  having: "have",
  does: "do",
  did: "do",
  done: "do",
  went: "go",
  gone: "go",
  arose: "arise",
  arisen: "arise",
  awoke: "awake",
  awoken: "awake",
  bore: "bear",
  borne: "bear",
  born: "bear",
  became: "become",
  began: "begin",
  begun: "begin",
  bent: "bend",
  bound: "bind",
  bit: "bite",
  bitten: "bite",
  bled: "bleed",
  blew: "blow",
  blown: "blow",
  broke: "break",
  broken: "break",
  bred: "breed",
  brought: "bring",
  built: "build",
  burnt: "burn",
  bought: "buy",
  caught: "catch",
  chose: "choose",
  chosen: "choose",
  came: "come",
  crept: "creep",
  dealt: "deal",
  dug: "dig",
  drew: "draw",
  drawn: "draw",
  dreamt: "dream",
  drank: "drink",
  drunk: "drink",
  drove: "drive",
  driven: "drive",
  ate: "eat",
  eaten: "eat",
  fell: "fall",
  fallen: "fall",
  fed: "feed",
  felt: "feel",
  fought: "fight",
  found: "find",
  fled: "flee",
  flew: "fly",
  flown: "fly",
  forbade: "forbid",
  forbidden: "forbid",
  forgot: "forget",
  forgotten: "forget",
  forgave: "forgive",
  forgiven: "forgive",
  froze: "freeze",
  frozen: "freeze",
  got: "get",
  gotten: "get",
  gave: "give",
  given: "give",
  grew: "grow",
  grown: "grow",
  hung: "hang",
  heard: "hear",
  hid: "hide",
  hidden: "hide",
  held: "hold",
  kept: "keep",
  knelt: "kneel",
  knew: "know",
  known: "know",
  laid: "lay",
  led: "lead",
  leant: "lean",
  leapt: "leap",
  learnt: "learn",
  left: "leave",
  lent: "lend",
  lay: "lie",
  lain: "lie",
  lying: "lie",
  lit: "light",
  lost: "lose",
  made: "make",
  meant: "mean",
  met: "meet",
  misled: "mislead",
  misunderstood: "misunderstand",
  overcame: "overcome",
  paid: "pay",
  proved: "prove",
  proven: "prove",
  ran: "run",
  said: "say",
  saw: "see",
  seen: "see",
  sought: "seek",
  sold: "sell",
  sent: "send",
  shook: "shake",
  shaken: "shake",
  shone: "shine",
  shot: "shoot",
  showed: "show",
  shown: "show",
  shrank: "shrink",
  shrunk: "shrink",
  sang: "sing",
  sung: "sing",
  sank: "sink",
  sunk: "sink",
  sat: "sit",
  slept: "sleep",
  slid: "slide",
  spoke: "speak",
  spoken: "speak",
  sped: "speed",
  spent: "spend",
  spun: "spin",
  stole: "steal",
  stolen: "steal",
  stuck: "stick",
  stung: "sting",
  stank: "stink",
  strode: "stride",
  struck: "strike",
  strung: "string",
  strove: "strive",
  striven: "strive",
  swore: "swear",
  sworn: "swear",
  swept: "sweep",
  swam: "swim",
  swum: "swim",
  swung: "swing",
  took: "take",
  taken: "take",
  taught: "teach",
  tore: "tear",
  torn: "tear",
  told: "tell",
  thought: "think",
  threw: "throw",
  thrown: "throw",
  underwent: "undergo",
  undergone: "undergo",
  understood: "understand",
  undertook: "undertake",
  undertaken: "undertake",
  upheld: "uphold",
  woke: "wake",
  woken: "wake",
  wore: "wear",
  worn: "wear",
  wove: "weave",
  woven: "weave",
  wept: "weep",
  won: "win",
  withdrew: "withdraw",
  withdrawn: "withdraw",
  withstood: "withstand",
  wrote: "write",
  written: "write",
  // Common -ing / -ed quirks
  dying: "die",
  tying: "tie",
  vying: "vie",
  controlled: "control",
  controlling: "control",
  studied: "study",
  applied: "apply",
  identified: "identify",
  modified: "modify",
  verified: "verify",
  quantified: "quantify",
  classified: "classify",
  simplified: "simplify",
  specified: "specify",
  satisfied: "satisfy",
  justified: "justify",
  amplified: "amplify",
  multiplied: "multiply",
  normalized: "normalize",
  optimized: "optimize",
  utilized: "utilize",
  minimized: "minimize",
  maximized: "maximize",
};

const WORD_RE = /^[a-zA-Z]+(?:[-'][a-zA-Z]+)*$/;
const PHRASE_WORD_RE = /^[a-zA-Z]+(?:-[a-zA-Z]+)*$/;
// Allow scientific notation in the local glossary only. Do not treat it as
// permission to append a formula or a long selection to the cloud notepad.
const TERM_TOKEN = /^[a-zA-Z0-9α-ωΑ-Ω₀-₉⁰¹²³⁴-⁹]+(?:[-‐‑–/][a-zA-Z0-9α-ωΑ-Ω₀-₉⁰¹²³⁴-⁹]+)*$/;
const COMPARABLE = new Set(
  ("big small large long short high low fast slow deep shallow wide narrow strong weak " +
    "great hard easy early late heavy light thick thin close far clear fine rough " +
    "simple complex safe noisy dry hot cold young old new near tall dark bright smooth sharp").split(" "),
);

const CONSONANTS = new Set("bcdfghjklmnpqrstvwxyz".split(""));

function isDoubledConsonant(stem: string): boolean {
  if (stem.length < 2) return false;
  const last = stem[stem.length - 1];
  const prev = stem[stem.length - 2];
  return last === prev && CONSONANTS.has(last) && last !== "s" && last !== "l" && last !== "z";
}

function isDoubleAllowed(stem: string): boolean {
  if (stem.length < 2) return false;
  const last = stem[stem.length - 1];
  const prev = stem[stem.length - 2];
  return last === prev && CONSONANTS.has(last);
}

/**
 * Clean raw text selected in a PDF/EPUB reader:
 * - Repairs line-break hyphenation (`algo-\nrithm` -> `algorithm`)
 * - Removes inline numeric citation markers at ends (`word[1]`)
 * - Collapses whitespace and trims surrounding quotes/brackets/punctuation
 */
export function cleanSelectedText(raw: string): string {
  if (!raw) return "";
  let s = raw
    // Repair soft hyphen / hard hyphen line breaks common in two-column PDFs
    .replace(/([a-zA-Z]+)-[ \t]*[\r\n]+\s*(?=[a-zA-Z])/g, (_, part: string) =>
      /^[A-Z]+$/.test(part) || /^(?:state|well|high|low|long|short|real|two|three|time|data|non)$/i.test(part)
        ? part + "-" : part)
    // Remove invisible soft hyphens
    .replace(/\u00ad/g, "")
    // Normalize curly apostrophes/quotes
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    // Collapse newlines & tabs
    .replace(/\s+/g, " ")
    .trim();

  // Trim surrounding punctuation, quotes, brackets, mathematical delimiters
  s = s
    .replace(/^[\s"'`“”‘’()[\]{}<>,.;:!?—–\-/\\*]+/, "")
    .replace(/[\s"'`“”‘’.,;:!?—–\-/\\*]+$/, "")
    .trim();

  // Strip trailing citation brackets like [1], [12, 13] even when followed by punctuation
  s = s.replace(/\s*\[\s*\d+(?:\s*[-,–]\s*\d+)*\s*\]\s*$/g, "").trim();

  // Final pass to trim remaining closing brackets/punctuation exposed by citation removal
  s = s
    .replace(/^[\s"'`“”‘’()[\]{}<>,.;:!?—–\-/\\*]+/, "")
    .replace(/[\s"'`“”‘’()[\]{}<>,.;:!?—–\-/\\*]+$/, "")
    .trim();

  return s;
}

/**
 * Keep longer noun phrases and scientific terms available for manual collection.
 */
export function classifySelection(raw: string): CleanedSelection {
  const cleaned = cleanSelectedText(raw);
  if (!cleaned) {
    return { raw, cleaned: "", normalized: "", kind: "empty", wordCount: 0 };
  }

  // Strip trailing possessive `'s` or `'` for single-word classification
  const withoutPossessive = cleaned.replace(/'s$/i, "").replace(/'$/, "").trim();
  const tokens = withoutPossessive.split(/\s+/).filter(Boolean);
  const wordCount = tokens.length;

  let kind: SelectionKind;
  if (
    wordCount === 1 &&
    withoutPossessive.length >= 2 &&
    withoutPossessive.length <= 45 &&
    WORD_RE.test(withoutPossessive)
  ) {
    kind = "word";
  } else if (
    wordCount >= 2 &&
    wordCount <= 4 &&
    withoutPossessive.length <= 40 &&
    tokens.every((t) => PHRASE_WORD_RE.test(t))
  ) {
    kind = "phrase";
  } else if (
    wordCount <= 8 && withoutPossessive.length <= 96 &&
    /[a-zA-Zα-ωΑ-Ω]/.test(withoutPossessive) &&
    tokens.every(t => TERM_TOKEN.test(t)) &&
    !/^(?:this|that|these|those|we|they|he|she|it|the|a|an)\s/i.test(withoutPossessive) &&
    !/\b(?:is|are|was|were|have|has|had|will|can|should|would|may|must|does|did)\b/i.test(withoutPossessive) &&
    !/^[a-zA-Z]$/.test(withoutPossessive)
  ) {
    kind = "term";
  } else {
    kind = "sentence";
  }

  const normalized =
    kind !== "sentence" ? withoutPossessive.toLowerCase() : cleaned;

  return {
    raw,
    cleaned: kind === "sentence" ? cleaned : withoutPossessive,
    normalized,
    kind,
    wordCount,
  };
}

/**
 * Generate ordered deduplicated candidate lemmas for a single English word.
 * The caller (MaiMemoManager) verifies candidates against MaiMemo's vocabulary API.
 */
export function generateLemmaCandidates(word: string): string[] {
  const lower = cleanSelectedText(word).replace(/'s$/i, "").toLowerCase();
  if (!lower) return [];

  const result: string[] = [];
  const push = (candidate: string) => {
    const c = candidate.trim().toLowerCase();
    if (c.length >= 2 && !result.includes(c)) {
      result.push(c);
    }
  };

  // Protected base forms should stay untouched first.
  if (PROTECTED_WORDS.has(lower) || /[A-Z].*[A-Z]/.test(word)) {
    push(lower);
    return result;
  }

  // Known irregular / academic Latin & Greek mapping takes highest priority.
  if (Object.hasOwn(IRREGULAR_MAP, lower)) {
    const irregular = IRREGULAR_MAP[lower];
    push(irregular);
    push(lower);
    return result;
  }

  // Plurals & 3rd-person singular (-ies / -ves / -es / -s)
  if (lower.endsWith("ies") && lower.length > 4) {
    push(lower.slice(0, -3) + "y");
  }
  if (/(?:ches|shes|xes|zes|sses|oes)$/.test(lower) && lower.length > 4) {
    push(lower.slice(0, -2));
  }
  if (lower.endsWith("ses") && lower.length > 4) {
    push(lower.slice(0, -1)); // e.g. analyses (handled above), causes -> cause, cases -> case
    push(lower.slice(0, -2)); // e.g. gases -> gas, biases -> bias
  }
  if (lower.endsWith("s") && !lower.endsWith("ss") && !lower.endsWith("is") && !lower.endsWith("us") && lower.length > 3) {
    push(lower.slice(0, -1));
  }

  const pushVerbStem = (stem: string) => {
    const keepStem = /(?:[aeiou]{2}[bdfklmnprt]|ck|ct|ft|ld|lk|ll|lp|mp|nd|ng|nt|pt|rd|rk|rm|rn|rt|sh|sk|ss|st|ch|w|x|y)$/.test(stem);
    push(keepStem ? stem : stem + "e");
    push(keepStem ? stem + "e" : stem);
  };

  // Past tense / past participle (-ied / -ed)
  if (lower.endsWith("ied") && lower.length > 4) {
    push(lower.slice(0, -3) + "y");
  } else if (lower.endsWith("ed") && lower.length > 3) {
    const stem = lower.slice(0, -2);
    if (isDoubledConsonant(stem)) push(stem.slice(0, -1));
    pushVerbStem(stem);
    if (stem.endsWith("ll")) push(stem.slice(0, -1));
  }

  // Present participle / gerund (-ing)
  if (lower.endsWith("ing") && lower.length > 4) {
    const stem = lower.slice(0, -3);
    if (isDoubledConsonant(stem)) {
      push(stem.slice(0, -1)); // running -> run, embedding -> embed
    }
    pushVerbStem(stem);
    if (isDoubleAllowed(stem) && !isDoubledConsonant(stem)) {
      push(stem.slice(0, -1)); // modelling -> model, travelling -> travel
    }
  }

  // A real dictionary match for "transform" doesn't make "transformer" a comparative.
  if (/(?:er|est)$/.test(lower)) {
    const stem = lower.replace(/(?:er|est)$/, "");
    const forms = [stem, stem + "e", stem.replace(/i$/, "y"), stem.replace(/(.)\1$/, "$1")];
    for (const form of forms) if (COMPARABLE.has(form)) push(form);
  }

  // Always include original word as fallback candidate.
  push(lower);
  return result;
}
