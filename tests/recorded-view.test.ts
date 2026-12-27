import { beforeAll, describe, expect, it } from "vitest";
import { ProviderError } from "@/providers/sse";
import { record } from "@/recorder";
import { startRecording, type Recording } from "@/recorder/recording";
import { arrange, dayRange, roundOf, timesRight, viewOf, whoAnswered } from "@/recorder/view";
import type { TargetSummary } from "@/runner/summary";
import { headline, verdicts } from "@/runner/verdicts";
import type { Suite } from "@/suites/types";
import { fakeClock, model, setup } from "./fakes";

const suite: Suite = {
  id: "tiny",
  name: "Tiny",
  description: "Two words.",
  cases: ["one", "two"].map((id) => ({ kind: "text" as const, id, input: `Say ${id}`, check: { type: "exact" as const, value: id }, sample: id })),
};
const right = (q: string) => q.replace("Say ", "");

let rec: Recording;
beforeAll(async () => {
  const steady = model("steady", right);
  const shaky = model("shaky", (q, time) => (q === "Say two" && time === 2 ? "deux" : right(q)));
  const half = model("half", (q, time) => (time > 1 ? new ProviderError("x", 429, undefined, true) : right(q)));
  rec = await startRecording({ suite, settings: { maxTokens: 100 }, rounds: 3, targets: [shaky, steady, half] });
  await record({ recordings: [rec], groups: [steady, shaky, half].map((m) => ({ perMinute: 60, targets: [m] })), clock: fakeClock(), source: "https://example.test/run/1" });
});

describe("what the page shows of a recording", () => {
  it("has the finished models, how far the others are, and where it came from", () => {
    expect(viewOf(rec)).toMatchObject({
      id: "tiny",
      name: "Tiny",
      cases: 2,
      rounds: 3,
      from: "2026-12-26",
      to: "2026-12-26",
      rows: [{ label: "SHAKY" }, { label: "STEADY" }],
      unfinished: [{ label: "HALF", done: 2, of: 6 }],
      sources: ["https://example.test/run/1"],
    });
  });
  it("names the model that answered only when it is not the one that was asked", () => {
    // The scripted models all say they are "<name>-build-7".
    const other = (name: string) => [{ name, answers: 6, of: 6 }];
    expect(viewOf(rec).rows.map((r) => r.answeredBy)).toEqual([other("shaky-build-7"), other("steady-build-7")]);
    const same = structuredClone(rec);
    for (const round of same.models[1].rounds) for (const a of Object.values(round)) a.answeredBy = "steady";
    expect(viewOf(same).rows.map((r) => r.answeredBy)).toEqual([other("shaky-build-7"), []]);
  });
  it("says how many of the answers came from another model, and leaves out those that name none", () => {
    const mixed = structuredClone(rec);
    const answers = mixed.models[1].rounds.flatMap((r) => Object.values(r));
    answers.forEach((a, i) => (a.answeredBy = [undefined, "other-lab/spare", "steady"][Math.min(i, 2)]));
    expect(viewOf(mixed).rows[1].answeredBy).toEqual([{ name: "other-lab/spare", answers: 1, of: 5 }]);
  });
  it("forgets an old run once all its answers were replaced", async () => {
    const steady = model("steady", right);
    const edited: Suite = { ...suite, system: "One word." };
    const next = await startRecording({ suite: edited, settings: { maxTokens: 100 }, rounds: 3, targets: [steady], previous: rec });
    await record({ recordings: [next], groups: [{ perMinute: 60, targets: [steady] }], clock: fakeClock(), source: "https://example.test/run/2" });
    expect(viewOf(next).sources).toEqual(["https://example.test/run/2"]);
  });
  it("gives the answers of one round, for the finished models", () => {
    const second = roundOf(rec, 2);
    expect(Object.keys(second)).toEqual(["shaky", "steady"]);
    expect(second.shaky.two).toMatchObject({ status: "done", output: "deux", score: { pass: false, detail: 'Expected "two"' } });
    expect(roundOf(rec, 1).shaky.two.score?.pass).toBe(true);
  });
  it("counts how many rounds a model got a case right", () => {
    expect([timesRight(rec, "shaky", "two"), timesRight(rec, "shaky", "one"), timesRight(rec, "steady", "two")]).toEqual([2, 3, 3]);
  });
});

describe("who answered", () => {
  it.each([
    [6, 0, "6 open models on GitHub's free machine"],
    [0, 3, "3 models on free plans"],
    [1, 1, "1 open model on GitHub's free machine and 1 model on free plans"],
  ])("%d open and %d hosted models: %s", (open, hosted, text) => {
    const [row] = viewOf(rec).rows;
    expect(whoAnswered([...Array(hosted).fill(row), ...Array(open).fill({ ...row, setup })])).toBe(text);
  });
});

describe("the order of the test sets", () => {
  const set = (id: string, cases: number, finished: number) => ({ ...viewOf(rec), id, cases, rows: Array(finished).fill(viewOf(rec).rows[0]) });
  const order = (...views: ReturnType<typeof set>[]) => arrange(views).map((v) => v.id);
  it("starts with the largest one that has models to compare, and leaves out those with none", () => {
    expect(order(set("small", 15, 8), set("large", 40, 3))).toEqual(["large", "small"]);
    expect(order(set("small", 15, 8), set("large", 40, 1))).toEqual(["small", "large"]);
    expect(order(set("small", 15, 1), set("large", 40, 0))).toEqual(["small"]);
  });
});

describe("dayRange", () => {
  it.each([
    ["2026-12-26", "2026-12-26", "26 December 2026"],
    ["2026-12-26", "2026-12-29", "26 to 29 December 2026"],
    ["2026-11-30", "2026-12-02", "30 November to 2 December 2026"],
    ["2026-12-30", "2027-01-02", "30 December 2026 to 2 January 2027"],
  ])("%s, %s: %s", (from, to, text) => expect(dayRange(from, to)).toBe(text));
});

describe("verdicts", () => {
  /** A model that passes the first `passes` of 40 cases. */
  const row = (id: string, passes: number): TargetSummary => ({
    targetId: id,
    label: id,
    scored: 40,
    passes,
    rate: passes / 40,
    low: 0,
    high: 1,
    errors: 0,
    cutOff: 0,
    pending: 0,
    medianFirstTokenMs: undefined,
    medianTotalMs: undefined,
    cost: undefined,
    inputTokens: 0,
    outputTokens: 0,
    byCase: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`c${i}`, i < passes])),
  });
  it("names the best, says when a gap could be luck, and when it could not", () => {
    const rows = [row("best", 38), row("close", 35), row("far", 20)];
    const v = verdicts(rows);
    expect(v.get("best")).toEqual({ text: "Highest score", tone: "best" });
    expect(v.get("close")).toEqual({ text: "No clear difference from the top", tone: "tie" });
    expect(v.get("far")).toEqual({ text: "Behind the top (p < 0.001)", tone: "behind" });
    expect(headline(rows)).toBe("2 models are too close to call on 40 cases.");
  });
  it("does not single out one of several models with the same top score", () => {
    const v = verdicts([row("a", 40), row("b", 40), row("c", 39)]);
    expect([v.get("a"), v.get("b")]).toEqual([
      { text: "Highest score, shared", tone: "best" },
      { text: "Highest score, shared", tone: "best" },
    ]);
    expect(v.get("c")?.tone).toBe("tie");
  });
  it("compares with every model that shares the top, whichever is listed first", () => {
    const passing = (id: string, right: (i: number) => boolean) => ({ ...row(id, 0), passes: 30, rate: 30 / 40, byCase: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`c${i}`, right(i)])) });
    // Both are right on 30 of 40. "c" is right on 21, all of them among the 30 of "a", and fewer among those of "b".
    const a = passing("a", (i) => i < 30);
    const b = passing("b", (i) => i >= 10);
    const c = row("c", 21);
    const forward = verdicts([a, b, c]).get("c");
    expect(forward).toEqual(verdicts([b, a, c]).get("c"));
    expect(forward).toEqual({ text: "No clear difference from the top", tone: "tie" });
    // On its own at the top, "a" is clearly better.
    expect(verdicts([a, c]).get("c")?.tone).toBe("behind");
  });
  it("does not let a model that finished only a few cases stand in for the top", () => {
    const only = (r: TargetSummary, n: number): TargetSummary => ({ ...r, scored: n, passes: n, rate: 1, errors: 40 - n, byCase: Object.fromEntries(Object.entries(r.byCase).slice(0, n)) });
    const [limited, perfect, weak] = [only(row("limited", 40), 3), row("perfect", 40), row("weak", 10)];
    for (const rows of [[limited, perfect, weak], [perfect, limited, weak], [weak, limited, perfect]]) {
      const v = verdicts(rows);
      expect([v.get("limited")?.tone, v.get("perfect")?.tone, v.get("weak")?.tone]).toEqual(["best", "best", "behind"]);
    }
  });
  it("never calls a model behind that did better on the cases both finished", () => {
    // "a" failed to run on 10 cases. On the 30 they share, only "b" was right on 7, and only "a" on none.
    const shared = Array.from({ length: 30 }, (_, i) => `c${i}`);
    const a = { ...row("a", 0), scored: 30, passes: 23, rate: 23 / 30, errors: 10, byCase: Object.fromEntries(shared.map((id, i) => [id, i < 23])) };
    const b = row("b", 30);
    expect(verdicts([a, b]).get("b")?.tone).toBe("tie");
    expect(headline([a, b])).toBe("2 models are too close to call on 40 cases.");
  });
  it("says when one model is clearly ahead, and nothing about a single model", () => {
    expect(headline([row("a", 40), row("b", 20)])).toBe("One model is clearly ahead on this test set.");
    expect(headline([row("a", 40)])).toBe("");
    expect(verdicts([row("a", 0)]).size).toBe(0);
  });
});
