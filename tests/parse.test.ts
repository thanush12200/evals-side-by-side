import { describe, expect, it } from "vitest";
import { parseSuiteCsv, parseSuiteJson } from "@/suites/parse";

describe("parseSuiteJson", () => {
  it("reads a small test set and fills in ids", () => {
    const s = parseSuiteJson(JSON.stringify({ name: "Mine", cases: [{ input: "2+2?", check: { type: "exact", value: "4" } }] }));
    expect(s.name).toBe("Mine");
    expect(s.cases[0]).toMatchObject({ id: "case-1", kind: "text", input: "2+2?" });
  });
  it("reads what a pattern means, which has to be text", () => {
    const set = (means: unknown) => JSON.stringify({ cases: [{ input: "x", check: { type: "regex", pattern: "a|b", means } }] });
    expect(parseSuiteJson(set("names a letter")).cases[0]).toMatchObject({ check: { means: "names a letter" } });
    expect(() => parseSuiteJson(set(5))).toThrow('Case 1: "means" must be text.');
  });
  it("names the case that is broken", () => {
    expect(() => parseSuiteJson(JSON.stringify({ cases: [{ input: "ok", check: { type: "exact", value: "x" } }, { input: "bad", check: { type: "nope" } }] }))).toThrow(/Case 2: check type/);
    expect(() => parseSuiteJson(JSON.stringify({ cases: [{ check: { type: "exact", value: "x" } }] }))).toThrow(/Case 1: "input" is missing/);
    expect(() => parseSuiteJson(JSON.stringify({ cases: [{ input: "a", check: { type: "regex", pattern: "(" } }] }))).toThrow(/not a valid regular expression/);
  });
  it("rejects repeated ids, empty sets and text that is not JSON", () => {
    const c = { id: "same", input: "a", check: { type: "exact", value: "x" } };
    expect(() => parseSuiteJson(JSON.stringify({ cases: [c, c] }))).toThrow(/used twice/);
    expect(() => parseSuiteJson(JSON.stringify({ cases: [] }))).toThrow(/non-empty/);
    expect(() => parseSuiteJson("nope")).toThrow(/not valid JSON/);
  });
});

describe("parseSuiteCsv", () => {
  it("reads rows, including quoted cells with commas", () => {
    const s = parseSuiteCsv('input,expected,check\n"What is 2, plus 2?",4,\nCapital of Karnataka?,Bengaluru,contains\n');
    expect(s.cases).toHaveLength(2);
    expect(s.cases[0]).toMatchObject({ input: "What is 2, plus 2?", check: { type: "exact", value: "4" } });
    expect(s.cases[1]).toHaveProperty("check", { type: "contains", value: "Bengaluru" });
  });
  it("says which row or column is wrong", () => {
    expect(() => parseSuiteCsv("question,answer\na,b")).toThrow(/"input" and "expected" columns/);
    expect(() => parseSuiteCsv("input,expected\na,")).toThrow(/Row 2/);
    expect(() => parseSuiteCsv("input,expected,check\na,b,fuzzy")).toThrow(/Row 2: check must be/);
  });
});
