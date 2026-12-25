import { beforeAll, describe, expect, it } from "vitest";
import type { Provider, StreamEvent } from "@/core/types";
import { demo, setDemoDelay } from "@/providers/demo";
import { ProviderError } from "@/providers/sse";
import { runSuite, type Cell, type Target } from "@/runner";
import { summarise } from "@/runner/summary";
import { basics } from "@/suites/builtin";
import type { Suite } from "@/suites/types";

beforeAll(() => setDemoDelay(0));

const tiny: Suite = {
  id: "tiny",
  name: "Tiny",
  description: "",
  system: "One word.",
  cases: [
    { kind: "text", id: "one", input: "Say yes", check: { type: "exact", value: "yes" }, sample: "yes" },
    { kind: "text", id: "two", input: "Say no", check: { type: "exact", value: "no" }, sample: "no" },
    { kind: "text", id: "three", input: "Say maybe", check: { type: "exact", value: "maybe" }, sample: "maybe" },
  ],
};

/** A provider that answers from a table, records what it was sent, and can fail or refuse on demand. */
function scripted(table: Record<string, string | Error | "REFUSE">, seen: string[][] = []): Provider {
  return {
    id: "scripted",
    label: "Scripted",
    needsKey: false,
    async listModels() {
      return [];
    },
    async *chat(req): AsyncIterable<StreamEvent> {
      seen.push(req.messages.map((m) => `${m.role}:${m.content}`));
      const q = req.messages[req.messages.length - 1].content;
      const a = table[q];
      if (a instanceof Error) throw a;
      if (a === "REFUSE") {
        yield { type: "done", stop: "refusal" };
        return;
      }
      for (const ch of a ?? "") yield { type: "text", text: ch };
      yield { type: "usage", usage: { inputTokens: 100, outputTokens: 10 } };
      yield { type: "done", stop: "end" };
    },
  };
}

const target = (provider: Provider, id = "t"): Target => ({
  id,
  provider,
  model: "m",
  label: id,
  price: { input: 1, output: 10 },
});

describe("runSuite", () => {
  it("sends the system prompt and the question, and scores each answer", async () => {
    const seen: string[][] = [];
    const p = scripted({ "Say yes": "yes", "Say no": "nope", "Say maybe": "Maybe." }, seen);
    const result = await runSuite({ suite: tiny, targets: [target(p)] });
    expect(seen).toContainEqual(["system:One word.", "user:Say yes"]);
    expect(result.t.one.score?.pass).toBe(true);
    expect(result.t.two.score?.pass).toBe(false);
    expect(result.t.three.score?.pass).toBe(true);
    expect(result.t.one.output).toBe("yes");
  });

  it("works out cost from tokens and price", async () => {
    const result = await runSuite({ suite: tiny, targets: [target(scripted({ "Say yes": "yes" }))] });
    // 100 input at $1 per million plus 10 output at $10 per million.
    expect(result.t.one.cost).toBeCloseTo(0.0002, 10);
  });

  it("reports a failed call as an error, not a wrong answer", async () => {
    const p = scripted({ "Say yes": "yes", "Say no": new Error("boom"), "Say maybe": "maybe" });
    const result = await runSuite({ suite: tiny, targets: [target(p)] });
    expect(result.t.two.status).toBe("error");
    expect(result.t.two.error).toBe("boom");
    expect(result.t.two.score).toBeUndefined();
    const [s] = summarise(result, tiny, [target(p)]);
    expect(s).toMatchObject({ scored: 2, passes: 2, errors: 1, rate: 1 });
  });

  it("counts a refusal as a fail with its own reason", async () => {
    const result = await runSuite({ suite: tiny, targets: [target(scripted({ "Say yes": "REFUSE" }))] });
    expect(result.t.one.score).toEqual({ pass: false, detail: "The model declined to answer" });
  });

  it("measures time to first token and total time with the injected clock", async () => {
    let t = 0;
    const result = await runSuite({
      suite: { ...tiny, cases: [tiny.cases[0]] },
      targets: [target(scripted({ "Say yes": "yes" }))],
      now: () => (t += 10),
    });
    // The clock is read when the case begins (10), when the call starts (20), at the first text (30) and at the end (40).
    expect(result.t.one.firstTokenMs).toBe(10);
    expect(result.t.one.totalMs).toBe(30);
  });

  describe("for an answer that is a tool call", () => {
    /** One attempt per list. A number passes that much time, anything else is sent. */
    const timed = async (...attempts: Array<Array<number | StreamEvent | Error>>) => {
      let t = 0;
      const p: Provider = {
        ...scripted({}),
        async *chat(): AsyncIterable<StreamEvent> {
          for (const step of attempts.shift()!) {
            if (typeof step === "number") t += step;
            else if (step instanceof Error) throw step;
            else yield step;
          }
        },
      };
      return (await runSuite({ suite: { ...tiny, cases: [tiny.cases[0]] }, targets: [target(p)], now: () => t, sleep: async () => {} })).t.one;
    };
    const start: StreamEvent = { type: "tool_start" };
    const rest: Array<number | StreamEvent> = [2000, { type: "tool_call", call: { id: "1", name: "f", args: {} } }, { type: "done", stop: "tool_use" }];
    it("the time to first token ends at its first piece", async () => {
      expect(await timed([300, start, ...rest])).toMatchObject({ firstTokenMs: 300, totalMs: 2300 });
    });
    it("a failed attempt does not count towards that time", async () => {
      expect(await timed([300, start, 50, new ProviderError("x", 503)], [500, start, ...rest])).toMatchObject({ attempts: 2, firstTokenMs: 500 });
    });
  });

  it("never runs more cases at once than the limit for one model", async () => {
    let live = 0;
    let peak = 0;
    const slow: Provider = {
      ...scripted({}),
      async *chat() {
        live++;
        peak = Math.max(peak, live);
        await new Promise((r) => setTimeout(r, 5));
        live--;
        yield { type: "done", stop: "end" };
      },
    };
    await runSuite({ suite: basics, targets: [target(slow)], perTarget: 2 });
    expect(peak).toBe(2);
  });

  it("marks unfinished cases as stopped when the run is stopped", async () => {
    const ctl = new AbortController();
    const cells: Cell[] = [];
    const p = scripted({ "Say yes": "yes", "Say no": "no", "Say maybe": "maybe" });
    const result = await runSuite({
      suite: tiny,
      targets: [target(p)],
      perTarget: 1,
      signal: ctl.signal,
      onCell: (c) => {
        cells.push(c);
        if (c.caseId === "one" && c.status === "done") ctl.abort();
      },
    });
    expect(result.t.one.status).toBe("done");
    expect(result.t.two.status).toBe("stopped");
    expect(result.t.three.status).toBe("stopped");
  });

  it("runs several models side by side and keeps their results apart", async () => {
    const a = target(scripted({ "Say yes": "yes", "Say no": "no", "Say maybe": "maybe" }), "a");
    const b = target(scripted({ "Say yes": "yes" }), "b");
    const result = await runSuite({ suite: tiny, targets: [a, b] });
    const [sa, sb] = summarise(result, tiny, [a, b]);
    expect(sa.passes).toBe(3);
    expect(sb.passes).toBe(1);
    expect(sa.cost).toBeCloseTo(0.0006, 10);
  });
});

describe("demo models", () => {
  it("give the same answers every time, and the careful one beats the guesser", async () => {
    const mk = (model: string): Target => ({ id: model, provider: demo, model, label: model });
    const targets = [mk("demo-careful"), mk("demo-guesser")];
    const first = summarise(await runSuite({ suite: basics, targets }), basics, targets);
    const second = summarise(await runSuite({ suite: basics, targets }), basics, targets);
    expect(first.map((s) => s.passes)).toEqual(second.map((s) => s.passes));
    expect(first[0].passes).toBeGreaterThan(first[1].passes);
    expect(first[0].scored).toBe(basics.cases.length);
  });
});

describe("retrying failed cases", () => {
  it("re-runs only the cases that failed and keeps the rest untouched", async () => {
    const calls: string[] = [];
    let healthy = false;
    const p: Provider = {
      ...scripted({}),
      async *chat(req): AsyncIterable<StreamEvent> {
        const q = req.messages[req.messages.length - 1].content;
        calls.push(q);
        if (q === "Say no" && !healthy) throw new Error("boom");
        yield { type: "text", text: q.replace("Say ", "") };
        yield { type: "done", stop: "end" };
      },
    };
    const t = target(p);
    const first = await runSuite({ suite: tiny, targets: [t] });
    expect(first.t.two.status).toBe("error");
    healthy = true;
    calls.length = 0;
    const second = await runSuite({ suite: tiny, targets: [t], previous: first, only: (tid, cid) => first[tid][cid].status === "error" });
    expect(calls).toEqual(["Say no"]);
    expect(second.t.two.score?.pass).toBe(true);
    expect(second.t.one).toBe(first.t.one);
    expect(summarise(second, tiny, [t])[0]).toMatchObject({ scored: 3, passes: 3, errors: 0 });
  });
});
