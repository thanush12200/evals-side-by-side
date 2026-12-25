import { describe, expect, it } from "vitest";
import { describeExpectation } from "@/suites/describe";
import type { Check, ToolCase } from "@/suites/types";

describe("what a case with tools expects, in words", () => {
  const said = (final: Check) => describeExpectation({ kind: "tool", id: "c", input: "x", expect: { calls: [], final }, sample: "" } satisfies ToolCase);
  it.each<[string, Check]>([
    ['is "144"', { type: "exact", value: "144" }],
    ['contains "144"', { type: "contains", value: "144" }],
    ['contains "flax" or "linseed"', { type: "any_of", values: ["flax", "linseed"] }],
    ["names a plant", { type: "regex", pattern: "flax", means: "names a plant" }],
    ["matches /flax/", { type: "regex", pattern: "flax" }],
    ['is JSON with {"a":1}', { type: "json", value: { a: 1 } }],
  ])("reads as a sentence: an answer that %s", (words, check) => {
    expect(said(check)).toBe(`no tool call, and an answer that ${words}`);
  });
});
