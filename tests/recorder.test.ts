import { describe, expect, it } from "vitest";
import type { Provider } from "@/core/types";
import { ProviderError } from "@/providers/sse";
import { record, type Group } from "@/recorder";
import { Gate } from "@/recorder/gate";
import { isFinished, left, startRecording, summariseRecording, type Recorded, type Recording } from "@/recorder/recording";
import type { Target } from "@/runner";
import type { Suite } from "@/suites/types";
import { fakeClock, model, setup } from "./fakes";

const settings = { maxTokens: 500 };
const suite: Suite = {
  id: "tiny",
  name: "Tiny",
  description: "",
  system: "One word.",
  cases: [
    { kind: "text", id: "one", input: "Say one", check: { type: "exact", value: "one" }, sample: "one" },
    { kind: "text", id: "two", input: "Say two", check: { type: "exact", value: "two" }, sample: "two" },
  ],
};

const right = (q: string) => q.replace("Say ", "");
const group = (...targets: Target[]): Group => ({ perMinute: 60, targets });
const start = (targets: Recorded[], previous?: Recording, s = suite) => startRecording({ suite: s, settings, rounds: 3, targets, previous });

describe("a recording", () => {
  it("asks every case in every round and keeps who answered, when, and in which run", async () => {
    const clock = fakeClock();
    const m = model("a", right);
    const rec = await start([m]);
    expect(left(rec, rec.models[0])).toHaveLength(6);
    await record({ recordings: [rec], groups: [group(m)], clock, source: "https://example.test/run/1" });
    expect(isFinished(rec, rec.models[0])).toBe(true);
    // A whole round before the next, so the rounds are spread out and not three copies in a row.
    expect(m.asked).toEqual(["Say one", "Say two", "Say one", "Say two", "Say one", "Say two"]);
    expect(rec.models[0]).toMatchObject({ id: "a", label: "A", via: "Fake", model: "a" });
    expect(rec.models[0].rounds[0].one).toMatchObject({ pass: true, output: "one", stop: "end", usage: { inputTokens: 10, outputTokens: 2 }, answeredBy: "a-build-7", source: "https://example.test/run/1" });
    expect(rec.models[0].rounds[0].one.at).toMatch(/^2026-12-26T00:00:/);
  });

  it("is saved after every answer, so a stopped job loses nothing", async () => {
    const m = model("a", right);
    const rec = await start([m]);
    const counts: number[] = [];
    await record({ recordings: [rec], groups: [group(m)], clock: fakeClock(), onAnswer: (r) => counts.push(6 - left(r, r.models[0]).length) });
    expect(counts).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("goes on from where it stopped, through a saved file", async () => {
    const m1 = model("a", (q, time) => (q === "Say two" && time === 2 ? new ProviderError("x", 429, undefined, true) : right(q)));
    const rec = await start([m1]);
    await record({ recordings: [rec], groups: [group(m1)], clock: fakeClock() });
    expect(left(rec, rec.models[0]).map((l) => `${l.round}:${l.case.id}`)).toEqual(["2:two", "3:one", "3:two"]);

    const m2 = model("a", right);
    const again = await start([m2], JSON.parse(JSON.stringify(rec)) as Recording);
    await record({ recordings: [again], groups: [group(m2)], clock: fakeClock() });
    expect(m2.asked).toEqual(["Say two", "Say one", "Say two"]);
    expect(isFinished(again, again.models[0])).toBe(true);
  });
});

describe("what is kept when the test set changes", () => {
  const recorded = async () => {
    const m = model("a", (q) => (q === "Say two" ? "zwei" : right(q)));
    const rec = await start([m]);
    await record({ recordings: [rec], groups: [group(m)], clock: fakeClock() });
    return { m, rec };
  };
  it("asks again only the case whose question changed", async () => {
    const { m, rec } = await recorded();
    const edited: Suite = { ...suite, cases: [suite.cases[0], { ...suite.cases[1], input: "Say two, please" }] };
    const next = await start([m], rec, edited);
    expect(left(next, next.models[0]).map((l) => l.case.id)).toEqual(["two", "two", "two"]);
  });
  it("asks everything again when the instructions or the settings change", async () => {
    const { m, rec } = await recorded();
    expect(left(await start([m], rec, { ...suite, system: "Two words." }), rec.models[0])).toHaveLength(0);
    const system = await start([m], rec, { ...suite, system: "Two words." });
    expect(left(system, system.models[0])).toHaveLength(6);
    const limit = await startRecording({ suite, settings: { maxTokens: 900 }, rounds: 3, targets: [m], previous: rec });
    expect(left(limit, limit.models[0])).toHaveLength(6);
  });
  it("keeps every answer when a tool is marked as read-only, which no model is told", async () => {
    const { m } = await recorded();
    const tool = { name: "look", description: "Look something up", parameters: { type: "object" } };
    const rec = await start([m], undefined, { ...suite, tools: [tool] });
    await record({ recordings: [rec], groups: [group(m)], clock: fakeClock() });
    const marked = await start([m], rec, { ...suite, tools: [{ ...tool, readOnly: true }] });
    expect(left(marked, marked.models[0])).toEqual([]);
    const renamed = await start([m], rec, { ...suite, tools: [{ ...tool, name: "search" }] });
    expect(left(renamed, renamed.models[0])).toHaveLength(6);
  });
  it("scores the kept answers again when only the check changed", async () => {
    const { m, rec } = await recorded();
    expect(rec.models[0].rounds[0].two.pass).toBe(false);
    const looser: Suite = { ...suite, cases: [suite.cases[0], { kind: "text", id: "two", input: "Say two", check: { type: "any_of", values: ["two", "zwei"] }, sample: "two" }] };
    const next = await start([m], rec, looser);
    expect(left(next, next.models[0])).toEqual([]);
    expect(next.models[0].rounds.map((r) => r.two.pass)).toEqual([true, true, true]);
  });
  it("keeps a finished model that is no longer on the list, and drops an unfinished one", async () => {
    const { rec } = await recorded();
    const half = model("b", (q, time) => (time > 1 ? new ProviderError("x", 429, undefined, true) : right(q)));
    const both = await start([half], rec);
    await record({ recordings: [both], groups: [group(half)], clock: fakeClock() });
    expect(both.models.map((m) => m.id)).toEqual(["b", "a"]);
    const next = await start([], both);
    expect(next.models.map((m) => m.id)).toEqual(["a"]);
  });
});

describe("a model that we run ourselves", () => {
  const recorded = async () => {
    const own = { ...model("own", right), setup };
    const hosted = model("hosted", right);
    const rec = await start([own, hosted]);
    await record({ recordings: [rec], groups: [group(own, hosted)], clock: fakeClock() });
    return { own, hosted, rec };
  };
  it("is recorded with its file and the way it was started", async () => {
    const { rec } = await recorded();
    expect(rec.models.map((m) => m.setup)).toEqual([setup, undefined]);
    expect(summariseRecording(rec).map((r) => r.setup)).toEqual([setup, undefined]);
  });
  it.each([
    ["the file", { sha256: "b2".repeat(32) }],
    ["the server", { server: "b2" }],
    ["an option that changes answers", { options: "--temp 1 --reasoning on" }],
  ])("is asked everything again when %s is another one, and the other models are not", async (_what, change) => {
    const { own, hosted, rec } = await recorded();
    const next = await start([{ ...own, setup: { ...setup, ...change } }, hosted], rec);
    expect(next.models.map((m) => left(next, m).length)).toEqual([6, 0]);
  });
  it("keeps its answers when the file is only described in other words", async () => {
    const { own, rec } = await recorded();
    const changed = { ...setup, maker: "Acme Labs", licence: "Apache-2.0", page: "https://example.test/moved", url: "https://example.test/moved.gguf" };
    const next = await start([{ ...own, setup: changed }], rec);
    expect(left(next, next.models[0])).toEqual([]);
    expect(next.models[0].setup).toEqual(changed);
  });
  it("says which processors its answers were made on, because they decide how long an answer takes", async () => {
    const own = { ...model("own", right), setup };
    let rec = await start([own]);
    const day = async (machine: string, answers: number) => {
      const time = new AbortController();
      const done = () => 6 - left(rec, rec.models[0]).length;
      const until = done() + answers;
      await record({ recordings: [rec], groups: [group(own)], clock: fakeClock(), machine, signal: time.signal, onAnswer: () => done() === until && time.abort() });
      rec = await start([own], rec);
    };
    await day("Slow 1", 2);
    await day("Fast 2", 3);
    await day("Slow 1", 1);
    expect(summariseRecording(rec)[0].machines).toEqual(["Slow 1", "Fast 2"]);
    const hosted = await recorded();
    expect(summariseRecording(hosted.rec).map((r) => r.machines)).toEqual([[], []]);
  });
  it("keeps its place after it leaves the list", async () => {
    const { rec } = await recorded();
    expect((await start([], rec)).models.map((m) => [m.id, m.setup])).toEqual([["own", setup], ["hosted", undefined]]);
  });
});

describe("answers that several jobs recorded at the same time", () => {
  /** What a job has that asked only one model and stopped after some answers. */
  const job = async (id: string, answers: number, s = suite) => {
    const time = new AbortController();
    const m = model(id, (q) => right(q));
    const rec = await start([m], undefined, s);
    await record({ recordings: [rec], groups: [group(m)], clock: fakeClock(), signal: time.signal, onAnswer: (r) => 6 - left(r, r.models[0]).length === answers && time.abort() });
    return { m, rec };
  };
  const together = (targets: Recorded[], previous: Recording | undefined, ...parts: Recording[]) => startRecording({ suite, settings, rounds: 3, targets, previous, parts });

  it("are put together in one recording", async () => {
    const [a, b] = [await job("a", 6), await job("b", 2)];
    const all = await together([a.m, b.m], undefined, b.rec, a.rec);
    expect(all.models.map((m) => [m.id, left(all, m).length])).toEqual([["a", 0], ["b", 4]]);
    expect(all.updatedAt).toBe(a.rec.updatedAt);
  });
  it("add to what was there, and never replace it", async () => {
    const before = await job("a", 2);
    const after = await job("a", 6);
    for (const round of after.rec.models[0].rounds) for (const answer of Object.values(round)) answer.source = "https://example.test/run/2";
    const all = await together([before.m], before.rec, after.rec);
    expect(left(all, all.models[0])).toEqual([]);
    expect(all.models[0].rounds.map((r) => [r.one.source, r.two.source])).toEqual([[undefined, undefined], ...Array(2).fill(Array(2).fill("https://example.test/run/2"))]);
  });
  it("do not count when the question has changed in the meantime", async () => {
    const old = await job("a", 6, { ...suite, cases: [suite.cases[0], { ...suite.cases[1], input: "Say two, please" }] });
    const all = await together([old.m], undefined, old.rec);
    expect(left(all, all.models[0]).map((l) => l.case.id)).toEqual(["two", "two", "two"]);
  });
});

describe("limits", () => {
  it("spaces calls out, and lets two callers take separate turns", async () => {
    const clock = fakeClock();
    const gate = new Gate(6, clock);
    const signal = new AbortController().signal;
    await Promise.all([gate.pass(signal), gate.pass(signal)]);
    expect(clock.slept).toEqual([10_000]);
    clock.ms += 60_000;
    await gate.pass(signal);
    expect(clock.slept).toEqual([10_000]);
    expect(gate.waitedMs).toBe(10_000);
  });
  it("stop a service for the day without touching the others", async () => {
    const over = () => new ProviderError("x", 429, undefined, true);
    const out = model("out", (_q, time) => (time > 1 ? over() : "one"));
    const next = model("next", over);
    const other = model("other", right);
    const rec = await start([out, next, other]);
    const report = await record({ recordings: [rec], groups: [group(out, next), group(other)], clock: fakeClock() });
    expect(out.asked).toHaveLength(3);
    // The second model shares the same allowance and finds that out with one call.
    expect(next.asked).toHaveLength(1);
    expect(isFinished(rec, rec.models[2])).toBe(true);
    expect(report.map((r) => [r.model, r.added, r.stopped])).toEqual([
      ["OUT", 2, "reached the day's limit"],
      ["NEXT", 0, "reached the day's limit"],
      ["OTHER", 6, undefined],
    ]);
  });
  it("of one model for the day leave the others that share its allowance alone", async () => {
    const popular = model("popular", () => new ProviderError("x", 429, undefined, true));
    const next = model("next", right);
    const rec = await start([popular, next]);
    const report = await record({ recordings: [rec], groups: [group(popular, next)], clock: fakeClock() });
    expect(report.map((r) => [r.model, r.added, r.stopped])).toEqual([
      ["POPULAR", 0, "reached the day's limit"],
      ["NEXT", 6, undefined],
    ]);
  });
  it("treat a request to wait for a long time as the end of the day", async () => {
    const clock = fakeClock();
    const m = model("a", () => new ProviderError("x", 429, 14 * 60_000));
    const rec = await start([m]);
    const [row] = await record({ recordings: [rec], groups: [group(m)], clock });
    expect(m.asked).toHaveLength(1);
    expect(clock.slept).toEqual([]);
    expect(row.stopped).toBe("was asked to wait 14 minutes");
  });
  it("let the next model go on when only one was asked to wait for a long time", async () => {
    const busy = model("busy", () => new ProviderError("x", 429, 10 * 60_000));
    const next = model("next", right);
    const rec = await start([busy, next]);
    const report = await record({ recordings: [rec], groups: [group(busy, next)], clock: fakeClock() });
    expect(report.map((r) => [r.model, r.added, r.stopped])).toEqual([
      ["BUSY", 0, "was asked to wait 10 minutes"],
      ["NEXT", 6, undefined],
    ]);
  });
  it("wait out a short one, and leave the waiting out of the answer times", async () => {
    const clock = fakeClock();
    let calls = 0;
    const m = model("a", (q) => (++calls === 1 ? new ProviderError("x", 429, 20_000) : right(q)), clock);
    const rec = await start([m]);
    await record({ recordings: [rec], groups: [{ perMinute: 2, targets: [m] }], clock });
    expect(clock.slept).toContain(20_000);
    for (const round of rec.models[0].rounds) for (const a of Object.values(round)) expect([a.firstTokenMs, a.totalMs]).toEqual([200, 300]);
  });
});

describe("a rate limit that does not say how long to wait", () => {
  it("is given long enough for a limit per minute to clear", async () => {
    const clock = fakeClock();
    let calls = 0;
    const m = model("a", (q) => (++calls <= 3 ? new ProviderError("x", 429) : right(q)));
    const rec = await start([m]);
    await record({ recordings: [rec], groups: [group(m)], clock });
    expect(clock.slept.slice(0, 3).reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(60_000);
    expect(isFinished(rec, rec.models[0])).toBe(true);
  });
});

describe("a job that runs out of time", () => {
  it("stops, and keeps what it has", async () => {
    const time = new AbortController();
    const m = model("a", (q, nth) => {
      if (q === "Say two" && nth === 2) time.abort();
      return right(q);
    });
    const next = model("b", right);
    const rec = await start([m, next]);
    const report = await record({ recordings: [rec], groups: [group(m, next)], clock: fakeClock(), signal: time.signal });
    expect(report.map((r) => r.stopped)).toEqual(["ran out of time", "ran out of time"]);
    expect(report[0].added).toBeGreaterThanOrEqual(3);
    expect(next.asked).toEqual([]);
  });
});

describe("trouble with one model", () => {
  it("a request the service will not take is reported with its reason, without anything that could be an id", async () => {
    const reason = "Unknown field additionalProperties for org_01hx7abc99 (request 8f14e45fceea167a, me@example.test)";
    const picky = model("picky", () => new ProviderError("X answered 400.", 400, undefined, false, reason));
    const rec = await start([picky, model("b", right)], undefined, { ...suite, cases: ["a", "b", "c"].map((id) => ({ kind: "text" as const, id, input: `Say ${id}`, check: { type: "exact" as const, value: id }, sample: id })) });
    const [row] = await record({ recordings: [rec], groups: [group(picky)], clock: fakeClock() });
    expect(row.stopped).toBe("three calls in a row failed, the last with 400: Unknown field additionalProperties for … (request …, …)");
    expect(JSON.stringify(rec)).not.toContain("additionalProperties");
  });
  it("what a service says about a call it could not read is kept without anything that could be an id", async () => {
    const m = model("a", right);
    const provider: Provider = {
      ...m.provider,
      async *chat() {
        yield { type: "tool_call", call: { id: "1", name: "", args: { __invalid_json: "{oops" }, unreadable: "Bad call from org_01hx7abc99 (me@example.test)" } };
        yield { type: "done", stop: "tool_use" };
      },
    };
    const target = { ...m, provider };
    const rec = await start([target]);
    await record({ recordings: [rec], groups: [group(target)], clock: fakeClock() });
    const answer = rec.models[0].rounds[0].one;
    expect(answer.toolCalls[0].unreadable).toBe("Bad call from … (…)");
    expect(JSON.stringify(rec)).not.toMatch(/org_01hx7abc99|example\.test/);
  });
  it("a model the service does not know is skipped, and the next one still runs", async () => {
    const gone = model("gone", () => new ProviderError("secret account detail org_123", 404));
    const fine = model("fine", right);
    const rec = await start([gone, fine]);
    const report = await record({ recordings: [rec], groups: [group(gone, fine)], clock: fakeClock() });
    expect(gone.asked).toHaveLength(1);
    expect(isFinished(rec, rec.models[1])).toBe(true);
    expect(report[0].stopped).toBe("the service answered 404");
    // Error text can name the account, and both the report and the file are public.
    expect(JSON.stringify([report, rec])).not.toContain("org_123");
  });
  it("a failed call is never kept as an answer, and three in a row end the day for that model", async () => {
    const down = model("down", () => new ProviderError("x", 503));
    const rec = await start([down]);
    const big: Suite = { ...suite, cases: ["a", "b", "c", "d", "e"].map((id) => ({ kind: "text" as const, id, input: `Say ${id}`, check: { type: "exact" as const, value: id }, sample: id })) };
    const rec2 = await start([down], undefined, big);
    const [row] = await record({ recordings: [rec2], groups: [group(down)], clock: fakeClock() });
    expect(new Set(down.asked).size).toBe(3);
    expect(rec2.models[0].rounds.every((r) => Object.keys(r).length === 0)).toBe(true);
    expect(row).toMatchObject({ added: 0, stopped: "three calls in a row failed, the last with 503" });
    expect(rec.models[0].rounds).toHaveLength(3);
  });
  it("one failed case does not stop the rest", async () => {
    const m = model("a", (q, time) => (q === "Say one" && time <= 4 ? new ProviderError("x", 503) : right(q)));
    const rec = await start([m]);
    const [row] = await record({ recordings: [rec], groups: [group(m)], clock: fakeClock() });
    expect(left(rec, rec.models[0]).map((l) => `${l.round}:${l.case.id}`)).toEqual(["1:one"]);
    expect(row).toMatchObject({ added: 5, left: 1 });
  });
});

describe("the summary of a recording", () => {
  it("counts a case only when every round was right, and shows the average beside it", async () => {
    const steady = model("steady", right);
    // Right on "two" in only two of three rounds.
    const shaky = model("shaky", (q, time) => (q === "Say two" && time === 2 ? "deux" : right(q)));
    const unfinished = model("unfinished", (q, time) => (time > 1 ? new ProviderError("x", 429, undefined, true) : right(q)));
    const rec = await start([steady, shaky, unfinished]);
    await record({ recordings: [rec], groups: [group(steady), group(shaky), group(unfinished)], clock: fakeClock() });
    const rows = summariseRecording(rec);
    expect(rows.map((r) => r.targetId)).toEqual(["steady", "shaky"]);
    expect(rows[0]).toMatchObject({ passes: 2, scored: 2, rate: 1, average: 1, byCase: { one: true, two: true } });
    expect(rows[1]).toMatchObject({ passes: 1, scored: 2, rate: 0.5, byCase: { one: true, two: false } });
    expect(rows[1].average).toBeCloseTo(5 / 6, 10);
  });
});
