import type { Check } from "@/suites/types";

export interface Score {
  pass: boolean;
  /** Short reason a person can read in the drill-down. */
  detail: string;
  /** For an order: the basket changed in a way the customer did not ask for. */
  unasked?: boolean;
}

/** Some models put spaces and hyphens that do not break inside dates, prices and ids. They count as ordinary ones. */
function plain(s: string): string {
  return s.replace(/[\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000]/g, " ").replace(/[\u2010\u2011]/g, "-");
}

/** Trim, collapse whitespace, and drop one layer of wrapping quotes or a final full stop. */
export function normalise(s: string): string {
  let t = s.normalize("NFC").trim().replace(/\s+/g, " ");
  t = t.replace(/^["'“‘`]+|["'”’`]+$/g, "").trim();
  t = t.replace(/[.。।]$/, "").trim();
  return t;
}

function fold(s: string, ignoreCase: boolean | undefined): string {
  return ignoreCase === false ? s : s.toLocaleLowerCase();
}

/** Pull the first JSON object or array out of an answer that may wrap it in prose or a code fence. */
export function extractJson(answer: string): unknown {
  const fenced = answer.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1], answer];
  for (const c of candidates) {
    if (!c) continue;
    const start = c.search(/[[{]/);
    if (start < 0) continue;
    const open = c[start];
    const close = open === "{" ? "}" : "]";
    const end = c.lastIndexOf(close);
    if (end <= start) continue;
    try {
      return JSON.parse(c.slice(start, end + 1));
    } catch {
      // try the next candidate
    }
  }
  return undefined;
}

/** True when every key in `want` is present in `got` with an equal value. Extra keys in `got` are fine. */
export function matchesPartial(got: unknown, want: unknown): boolean {
  if (want === null || typeof want !== "object") {
    if (typeof want === "string" && typeof got === "string") {
      return normalise(got).toLocaleLowerCase() === normalise(want).toLocaleLowerCase();
    }
    return got === want;
  }
  if (Array.isArray(want)) {
    if (!Array.isArray(got) || got.length !== want.length) return false;
    return want.every((w, i) => matchesPartial(got[i], w));
  }
  if (got === null || typeof got !== "object" || Array.isArray(got)) return false;
  const g = got as Record<string, unknown>;
  return Object.entries(want as Record<string, unknown>).every(([k, v]) => matchesPartial(g[k], v));
}

/** Drop what a model wraps around its answer: reasoning blocks and markdown emphasis. */
export function cleanAnswer(raw: string): string {
  let t = raw.replace(/<(think|thinking)>[\s\S]*?<\/\1>/gi, "");
  // A reasoning block that never closed means the answer never started.
  t = t.replace(/<(think|thinking)>[\s\S]*$/i, "");
  t = t.replace(/\*\*([\s\S]+?)\*\*/g, "$1").replace(/__([\s\S]+?)__/g, "$1").replace(/`([^`\n]+)`/g, "$1");
  return t.trim();
}

const LEAD_IN = /^(?:the\s+)?(?:final\s+)?answer(?:\s+is)?\s*[:\-]?\s*/i;

/** The forms of an answer an exact check accepts: the whole thing or its last line, with or without a lead-in. */
function exactCandidates(answer: string): string[] {
  const clean = plain(cleanAnswer(answer));
  const lines = clean.split(/\n/).map((l) => l.trim()).filter(Boolean);
  const last = lines[lines.length - 1] ?? "";
  return [...new Set([clean, last, clean.replace(LEAD_IN, ""), last.replace(LEAD_IN, "")])];
}

const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;

/** True when `needle` appears in `hay`, by default only as a whole word. */
export function containsText(hay: string, needle: string, partial = false): boolean {
  if (!needle) return false;
  if (partial) return hay.includes(needle);
  for (let at = hay.indexOf(needle); at >= 0; at = hay.indexOf(needle, at + 1)) {
    const before = at > 0 ? [...hay.slice(0, at)].pop() : undefined;
    const after = [...hay.slice(at + needle.length)][0];
    if (!(before && WORD_CHAR.test(before)) && !(after && WORD_CHAR.test(after))) return true;
  }
  return false;
}

function comparable(s: string, ignoreCase: boolean | undefined): string {
  return fold(plain(s).normalize("NFC"), ignoreCase);
}

export function scoreText(answer: string, check: Check): Score {
  switch (check.type) {
    case "exact": {
      const want = fold(normalise(plain(check.value)), check.ignoreCase);
      const pass = exactCandidates(answer).some((c) => fold(normalise(c), check.ignoreCase) === want);
      return { pass, detail: pass ? "Matches the expected answer" : `Expected "${check.value}"` };
    }
    case "contains": {
      const pass = containsText(comparable(cleanAnswer(answer), check.ignoreCase), comparable(check.value, check.ignoreCase), check.partial);
      return { pass, detail: pass ? `Contains "${check.value}"` : `Does not contain "${check.value}"` };
    }
    case "any_of": {
      const a = comparable(cleanAnswer(answer), check.ignoreCase);
      const hit = check.values.find((v) => containsText(a, comparable(v, check.ignoreCase), check.partial));
      return hit
        ? { pass: true, detail: `Contains "${hit}"` }
        : { pass: false, detail: `Contains none of: ${check.values.join(", ")}` };
    }
    case "regex": {
      let re: RegExp;
      try {
        re = new RegExp(check.pattern, check.flags ?? "i");
      } catch {
        return { pass: false, detail: `The test's pattern is not valid: ${check.pattern}` };
      }
      const clean = cleanAnswer(answer);
      // As it was written too, for a pattern that looks for a special space itself.
      const pass = [plain(clean), clean].some((form) => form.search(re) >= 0);
      if (check.means) return { pass, detail: pass ? `The answer ${check.means}` : `Expected an answer that ${check.means}` };
      return { pass, detail: pass ? `Matches /${check.pattern}/` : `Does not match /${check.pattern}/` };
    }
    case "json": {
      const got = extractJson(answer.replace(/<(think|thinking)>[\s\S]*?<\/\1>/gi, ""));
      if (got === undefined) return { pass: false, detail: "The answer has no JSON in it" };
      const pass = matchesPartial(got, check.value);
      return { pass, detail: pass ? "JSON has the expected values" : "JSON is missing an expected value" };
    }
  }
}
