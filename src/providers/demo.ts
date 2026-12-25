import type { ChatRequest, ModelInfo, Provider, StreamEvent } from "@/core/types";
import { BUILTIN_SUITES } from "@/suites/builtin";
import { exampleCall } from "@/suites/describe";
import { askedOf, listBasket, SET_BASKET } from "@/suites/orders";
import type { Case } from "@/suites/types";

// Scripted stand-ins so the page can be tried with no key. They are not models:
// each looks the case up and does the right thing a fixed share of the time.
const SKILL: Record<string, number> = { "demo-careful": 93, "demo-hasty": 67, "demo-guesser": 40 };

const MODELS: ModelInfo[] = [
  { id: "demo-careful", label: "Demo: careful (scripted)", price: { input: 3, output: 15 } },
  { id: "demo-hasty", label: "Demo: hasty (scripted)", price: { input: 0.5, output: 2 } },
  { id: "demo-guesser", label: "Demo: guesser (scripted)", price: { input: 0.1, output: 0.4 } },
];

interface Script {
  calls: Array<ReturnType<typeof exampleCall>>;
  /** One call per turn for agent cases, all at once otherwise. */
  stepwise: boolean;
  final: string;
}

const scripts = new Map<string, Script>();

function scriptFor(c: Case): Script {
  if (c.kind === "text") return { calls: [], stepwise: false, final: c.sample };
  if (c.kind === "order") {
    const { basket } = c.expect;
    const changes = listBasket(basket) !== listBasket(c.basket ?? []);
    return { calls: changes ? [{ name: SET_BASKET.name, args: { items: basket } }] : [], stepwise: false, final: c.sample };
  }
  return { calls: c.expect.calls.map(exampleCall), stepwise: c.kind === "agent", final: c.sample };
}

for (const suite of BUILTIN_SUITES) teachDemo(suite.cases);

/** Let a pasted test set work with the demo models too. */
export function teachDemo(cases: Case[]): void {
  for (const c of cases) scripts.set(askedOf(c), scriptFor(c));
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

let delayMs = 20;
/** Tests set this to 0. */
export function setDemoDelay(ms: number): void {
  delayMs = ms;
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (ms <= 0) return resolve();
    const onAbort = () => {
      clearTimeout(t);
      reject(new DOMException("Stopped", "AbortError"));
    };
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });

export const demo: Provider = {
  id: "demo",
  label: "Demo (no key)",
  needsKey: false,

  async listModels() {
    return MODELS;
  },

  async *chat(req: ChatRequest, _key, signal): AsyncIterable<StreamEvent> {
    const question = req.messages.find((m) => m.role === "user")?.content ?? "";
    const script = scripts.get(question);
    const roll = hash(`${req.model}|${question}`) % 100;
    const right = script !== undefined && (script.final !== "" || script.calls.length > 0) && roll < (SKILL[req.model] ?? 50);
    const turnsSoFar = req.messages.filter((m) => m.role === "assistant").length;
    const inputTokens = Math.ceil(req.messages.reduce((n, m) => n + m.content.length, 0) / 4);

    // Slower models wait longer before the first word, so the speed columns have something to show.
    await sleep(delayMs * (req.model === "demo-careful" ? 14 : req.model === "demo-hasty" ? 6 : 3), signal);

    const callsNow = !right || !script ? [] : script.stepwise ? script.calls.slice(turnsSoFar, turnsSoFar + 1) : turnsSoFar === 0 ? script.calls : [];
    if (callsNow.length > 0) {
      for (const [i, c] of callsNow.entries()) {
        yield { type: "tool_call", call: { id: `demo_${turnsSoFar}_${i}`, name: c.name, args: c.args } };
      }
      yield { type: "usage", usage: { inputTokens, outputTokens: 12 * callsNow.length } };
      yield { type: "done", stop: "tool_use" };
      return;
    }

    // A wrong turn is either a shrug or, for a tool case, a call to the right tool with nothing filled in.
    if (!right && script && script.calls.length > 0 && turnsSoFar === 0 && roll % 2 === 0) {
      yield { type: "tool_call", call: { id: "demo_0_0", name: script.calls[0].name, args: {} } };
      yield { type: "usage", usage: { inputTokens, outputTokens: 8 } };
      yield { type: "done", stop: "tool_use" };
      return;
    }

    const reply = right ? script!.final : "I am not sure.";
    for (const word of reply.split(/(?<=\s)/)) {
      if (word) yield { type: "text", text: word };
      await sleep(delayMs, signal);
    }
    yield { type: "usage", usage: { inputTokens, outputTokens: Math.max(1, Math.ceil(reply.length / 4)) } };
    yield { type: "done", stop: "end" };
  },
};
