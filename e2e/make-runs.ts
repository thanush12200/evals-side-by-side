// Makes the recordings the browser tests use, with the real recorder and scripted models in place of real ones.
import { rmSync } from "node:fs";
import type { Provider } from "@/core/types";
import { demo, setDemoDelay } from "@/providers/demo";
import { ProviderError } from "@/providers/sse";
import { runRecorder, type Allowance } from "@/recorder/command";
import { BUILTIN_SUITES } from "@/suites/builtin";
import { toolUse } from "@/suites/tool-use";

const dir = ".record/runs";
const DAY = 24 * 60 * 60_000;
setDemoDelay(0);

const clock = {
  ms: 0,
  now: () => clock.ms,
  date: () => new Date(Date.UTC(2026, 11, 26) + clock.ms),
  sleep: async (ms: number) => {
    clock.ms += ms;
  },
};

/** A model with a level of skill for each round, that stops after a number of calls as if its day were over. */
function scripted(levels: string[], { calls = Infinity, answersAs = () => undefined }: { calls?: number; answersAs?: (question: string) => string | undefined } = {}): Provider {
  const asked = new Map<string, number>();
  let made = 0;
  return {
    ...demo,
    id: "test",
    label: "Test service",
    needsKey: true,
    async *chat(req, key, signal) {
      if (++made > calls) throw new ProviderError("over", 429, undefined, true);
      const question = req.messages.find((m) => m.role === "user")!.content;
      const model = answersAs(question) ?? req.model;
      const firstTurn = !req.messages.some((m) => m.role === "assistant");
      if (firstTurn) asked.set(question, (asked.get(question) ?? 0) + 1);
      clock.ms += 400;
      for await (const event of demo.chat({ ...req, model: levels[(asked.get(question)! - 1) % levels.length] }, key, signal)) {
        yield event.type === "done" ? { ...event, model } : event;
      }
      clock.ms += 300;
    },
  };
}

const allowance = (label: string, provider: Provider): Allowance => ({ secret: "KEY", perMinute: 60, provider, models: [{ model: label.toLowerCase().replace(/ /g, "-"), label }] });

rmSync(dir, { recursive: true, force: true });
const options = { env: { KEY: "made-up" }, dir, suites: BUILTIN_SUITES, clock };
const steady = scripted(["demo-careful"]);
const oneQuestion = toolUse.cases[0].input;
const shaky = scripted(["demo-careful", "demo-careful", "demo-hasty"], { answersAs: (question) => (question === oneQuestion ? "other-lab/spare" : undefined) });
const guesser = scripted(["demo-guesser"], { answersAs: () => "other-lab/guesser-2" });
await runRecorder({ ...options, allowances: [allowance("Steady", steady), allowance("Shaky", shaky)], source: "https://example.test/runs/1" });
clock.ms += 3 * DAY;
const { report } = await runRecorder({
  ...options,
  allowances: [allowance("Steady", steady), allowance("Shaky", shaky), allowance("Guesser", guesser), allowance("Unfinished", scripted(["demo-careful"], { calls: 70 }))],
  source: "https://example.test/runs/2",
});
console.log(report);
