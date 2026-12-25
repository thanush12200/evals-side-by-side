import { describe, expect, it } from "vitest";
import { extractJson, matchesPartial, normalise, scoreText } from "@/scorers";
import { BUILTIN_SUITES } from "@/suites/builtin";

describe("normalise", () => {
  it("trims, collapses spaces and drops wrapping quotes and a final full stop", () => {
    expect(normalise('  "Bengaluru."  ')).toBe("Bengaluru");
    expect(normalise("a   b\n c")).toBe("a b c");
  });
  it("drops a Devanagari full stop too", () => {
    expect(normalise("हाँ।")).toBe("हाँ");
  });
});

describe("scoreText", () => {
  it("exact ignores case and punctuation by default", () => {
    expect(scoreText("Monday.", { type: "exact", value: "monday" }).pass).toBe(true);
    expect(scoreText("It is Monday", { type: "exact", value: "Monday" }).pass).toBe(false);
  });
  it("exact can be made case sensitive", () => {
    expect(scoreText("monday", { type: "exact", value: "Monday", ignoreCase: false }).pass).toBe(false);
  });
  it("contains and any_of look inside a longer answer", () => {
    expect(scoreText("The capital is Bangalore.", { type: "any_of", values: ["Bengaluru", "Bangalore"] }).pass).toBe(true);
    expect(scoreText("Mysuru", { type: "any_of", values: ["Bengaluru", "Bangalore"] }).pass).toBe(false);
    expect(scoreText("about 43 or so", { type: "contains", value: "43" }).pass).toBe(true);
  });
  it("matches Kannada text whichever way its characters were composed", () => {
    const composed = "ಬೆಂಗಳೂರು".normalize("NFC");
    const decomposed = composed.normalize("NFD");
    expect(scoreText(decomposed, { type: "contains", value: composed }).pass).toBe(true);
  });
  it("treats every kind of space in an answer as an ordinary one, and keeps line breaks", () => {
    for (const space of ["\u00a0", "\u202f", "\u2009", "\u3000"]) {
      expect(scoreText(`It arrives on 6${space}January.`, { type: "regex", pattern: "6 january" }).pass).toBe(true);
      expect(scoreText(`It arrives on 6${space}January.`, { type: "contains", value: "6 January" }).pass).toBe(true);
    }
    expect(scoreText("one\ntwo", { type: "regex", pattern: "one two" }).pass).toBe(false);
  });
  it("regex reports a broken pattern as a failed check, not a crash", () => {
    const r = scoreText("x", { type: "regex", pattern: "(" });
    expect(r.pass).toBe(false);
    expect(r.detail).toMatch(/not valid/);
  });
  it("json finds the object inside prose or a code fence", () => {
    const check = { type: "json" as const, value: { name: "Meera", age: 34 } };
    expect(scoreText('Here you go:\n```json\n{"name":"Meera","age":34,"city":"Hospet"}\n```', check).pass).toBe(true);
    expect(scoreText('{"name":"Meera","age":"34"}', check).pass).toBe(false);
    expect(scoreText("Meera is 34", check).detail).toMatch(/no JSON/);
  });
});

describe("matchesPartial", () => {
  it("allows extra keys but not missing ones", () => {
    expect(matchesPartial({ a: 1, b: 2 }, { a: 1 })).toBe(true);
    expect(matchesPartial({ b: 2 }, { a: 1 })).toBe(false);
  });
  it("needs lists to match in order and length", () => {
    expect(matchesPartial(["x", "y"], ["x", "y"])).toBe(true);
    expect(matchesPartial(["y", "x"], ["x", "y"])).toBe(false);
    expect(matchesPartial(["x"], ["x", "y"])).toBe(false);
  });
  it("compares text loosely and numbers strictly", () => {
    expect(matchesPartial({ n: " Meera " }, { n: "meera" })).toBe(true);
    expect(matchesPartial({ n: 34.0 }, { n: 34 })).toBe(true);
    expect(matchesPartial({ n: "34" }, { n: 34 })).toBe(false);
  });
});

describe("a pattern with its meaning in words", () => {
  const check = { type: "regex" as const, pattern: "shipped|on its way", means: "says the order has shipped" };
  it("gives the reason in words", () => {
    expect(scoreText("It is on its way.", check)).toEqual({ pass: true, detail: "The answer says the order has shipped" });
    expect(scoreText("No idea.", check)).toEqual({ pass: false, detail: "Expected an answer that says the order has shipped" });
  });
});

describe("extractJson", () => {
  it("returns undefined when there is nothing to parse", () => {
    expect(extractJson("no braces here")).toBeUndefined();
    expect(extractJson("{broken")).toBeUndefined();
  });
});

describe("built-in test sets", () => {
  for (const suite of BUILTIN_SUITES) {
    it(`${suite.name}: every case's sample answer passes its own check`, () => {
      for (const c of suite.cases) {
        if (c.kind === "text") expect(scoreText(c.sample, c.check).pass, `${suite.id}/${c.id}`).toBe(true);
        if (c.kind !== "text" && c.expect.final) expect(scoreText(c.sample, c.expect.final).pass, `${suite.id}/${c.id}`).toBe(true);
      }
    });
    it(`${suite.name}: an unrelated answer fails every case`, () => {
      for (const c of suite.cases) {
        if (c.kind === "text") expect(scoreText("I am not sure.", c.check).pass, `${suite.id}/${c.id}`).toBe(false);
        if (c.kind !== "text" && c.expect.final) expect(scoreText("I am not sure.", c.expect.final).pass, `${suite.id}/${c.id}`).toBe(false);
      }
    });
    it(`${suite.name}: case ids are unique`, () => {
      expect(new Set(suite.cases.map((c) => c.id)).size).toBe(suite.cases.length);
    });
  }
});
