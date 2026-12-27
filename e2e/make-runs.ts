// Makes the recordings the browser tests use, with the real recorder and scripted models in place of real ones.
import { rmSync } from "node:fs";
import type { Provider } from "@/core/types";
import { demo, setDemoDelay } from "@/providers/demo";
import { ProviderError } from "@/providers/sse";
import { collect, hostedTargets, recordOne, runRecorder, type Allowance } from "@/recorder/command";
import type { Recorded, Setup } from "@/recorder/recording";
import { BUILTIN_SUITES } from "@/suites/builtin";
import { toolUse } from "@/suites/tool-use";

const dir = ".record/runs";
const parts = ".record/made-up-parts";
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

const slug = (label: string) => label.toLowerCase().replace(/ /g, "-");
const allowance = (label: string, provider: Provider): Allowance => ({ secret: "KEY", perMinute: 60, provider, models: [{ model: slug(label), label }] });
const open = (label: string, provider: Provider, file: Partial<Setup>): Recorded => ({
  id: `local/${slug(label)}`,
  provider: { ...provider, id: "local", label: "llama.cpp" },
  model: slug(label),
  label,
  setup: {
    maker: "Acme",
    licence: "Apache-2.0",
    page: `https://example.test/${slug(label)}`,
    url: `https://example.test/${slug(label)}/resolve/${"0f".repeat(20)}/${slug(label)}-with-a-long-name-Q4_K_M.gguf`,
    bytes: 4_100_000_000,
    sha256: "5e".repeat(32),
    options: "--temp 1",
    thinks: false,
    server: "b1",
    ...file,
  },
});

for (const old of [dir, parts]) rmSync(old, { recursive: true, force: true });
const oneQuestion = toolUse.cases[0].input;
const steady = allowance("Steady", scripted(["demo-careful"]));
const guesser = allowance("Guesser", scripted(["demo-guesser"], { answersAs: () => "other-lab/guesser-2" }));
const shaky = open("Shaky", scripted(["demo-careful", "demo-careful", "demo-hasty"], { answersAs: (question) => (question === oneQuestion ? "other-lab/spare" : undefined) }), {});
const unfinished = open("Unfinished", scripted(["demo-careful"], { calls: 70 }), { bytes: 12_100_000_000, thinks: true });

/** One run of the workflow: a job for the services, one for each open model, and one that puts it all together. */
async function run(number: number, allowances: Allowance[], models: Recorded[]) {
  const work = { dir, suites: BUILTIN_SUITES, clock, source: `https://example.test/runs/${number}` };
  await runRecorder({ ...work, out: `${parts}/services`, env: { KEY: "made-up" }, allowances, others: models });
  for (const target of models) await recordOne({ ...work, out: `${parts}/${target.model}`, target, machine: `Made-up Processor ${number}` });
  return collect({ ...work, parts, targets: models, others: hostedTargets(allowances) });
}
await run(1, [steady], [shaky]);
clock.ms += 3 * DAY;
const { report } = await run(2, [steady, guesser], [shaky, unfinished]);
console.log(report);
