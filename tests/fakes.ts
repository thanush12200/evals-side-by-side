import type { ChatRequest, Provider, StreamEvent } from "@/core/types";
import type { Clock } from "@/recorder";
import type { Setup } from "@/recorder/recording";
import type { Target } from "@/runner";

/** Time that moves only when something sleeps, or when a test moves it. */
export function fakeClock(): Clock & { ms: number; slept: number[] } {
  const c = {
    ms: 0,
    slept: [] as number[],
    now: () => c.ms,
    date: () => new Date(Date.UTC(2026, 11, 26) + c.ms),
    sleep: async (ms: number) => {
      c.slept.push(ms);
      c.ms += ms;
    },
  };
  return c;
}

/** A model file that does not exist, for models that we would run ourselves. */
export const setup: Setup = {
  maker: "Acme",
  licence: "MIT",
  page: "https://example.test/small",
  url: "https://example.test/small/small-Q4.gguf",
  bytes: 1_500_000_000,
  sha256: "a1".repeat(32),
  options: "--temp 1 --reasoning off",
  thinks: false,
  server: "b1",
};

type Reply = string | Error;
/** A model whose answers come from a function of the question and how many times it was asked. */
export function model(id: string, answer: (question: string, time: number, req: ChatRequest) => Reply, clock?: { ms: number }): Target & { asked: string[] } {
  const asked: string[] = [];
  const provider: Provider = {
    id: "fake",
    label: "Fake",
    needsKey: false,
    listModels: async () => [],
    async *chat(req): AsyncIterable<StreamEvent> {
      const q = req.messages[req.messages.length - 1].content;
      asked.push(q);
      const a = answer(q, asked.filter((x) => x === q).length, req);
      if (a instanceof Error) throw a;
      if (clock) clock.ms += 200;
      yield { type: "text", text: a };
      if (clock) clock.ms += 100;
      yield { type: "usage", usage: { inputTokens: 10, outputTokens: 2 } };
      yield { type: "done", stop: "end", model: `${id}-build-7` };
    },
  };
  return { id, provider, model: id, label: id.toUpperCase(), asked };
}
