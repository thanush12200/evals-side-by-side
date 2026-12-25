// What a recorded run needs from the providers and the runner.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatRequest, Provider, StreamEvent } from "@/core/types";
import { openAICompat } from "@/providers/openai-compat";
import { httpError, ProviderError } from "@/providers/sse";
import { runSuite, scoreCell, type Target } from "@/runner";
import type { Suite } from "@/suites/types";

afterEach(() => vi.unstubAllGlobals());

function sse(lines: unknown[]): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(ctl) {
      for (const l of lines) ctl.enqueue(enc.encode(typeof l === "string" ? l : `data: ${JSON.stringify(l)}\n\n`));
      ctl.close();
    },
  });
  return new Response(body, { status: 200 });
}

async function collect(it: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> {
  const out: StreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

const p = openAICompat({ id: "x", label: "X", baseUrl: "https://example.test/v1" });
const ask = (req: Partial<ChatRequest> = {}) => collect(p.chat({ model: "m", messages: [{ role: "user", content: "hi" }], ...req }, "k", new AbortController().signal));

const weather: Suite = {
  id: "w",
  name: "W",
  description: "",
  tools: [{ name: "get_weather", description: "", parameters: { type: "object", properties: { city: { type: "string" } }, required: ["city"] } }],
  cases: [{ kind: "tool", id: "c", input: "Weather in Hospet?", expect: { calls: [{ name: "get_weather", args: { city: "Hospet" } }] }, sample: "" }],
};
const text: Suite = {
  id: "t",
  name: "T",
  description: "",
  cases: [{ kind: "text", id: "c", input: "q", check: { type: "exact", value: "43" }, sample: "43" }],
};
const target = (provider: Provider): Target => ({ id: "t", provider, model: "m", label: "t", key: "k" });
const provider = (chat: Provider["chat"]): Provider => ({ id: "p", label: "P", needsKey: false, listModels: async () => [], chat });
const noWait = async () => {};

describe("the model that answered", () => {
  it("is reported when the answer ends, as the service named it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => sse([{ model: "acme/big-2026-12", choices: [{ delta: { content: "43" }, finish_reason: "stop" }] }, "data: [DONE]\n\n"])));
    expect((await ask()).at(-1)).toEqual({ type: "done", stop: "end", model: "acme/big-2026-12" });
  });
  it("is kept with the result", async () => {
    const result = await runSuite({
      suite: text,
      targets: [
        target(
          provider(async function* () {
            yield { type: "text", text: "43" };
            yield { type: "done", stop: "end", model: "acme/big-2026-12" };
          }),
        ),
      ],
    });
    expect(result.t.c.answeredBy).toBe("acme/big-2026-12");
  });
  it.each([
    ["first", ["other-lab/spare", "m"]],
    ["last", ["m", "other-lab/spare"]],
  ])("is kept when it was another one than asked for on the %s turn only", async (_when, names) => {
    let turn = 0;
    const p = provider(async function* () {
      const model = names[turn++];
      if (turn === 1) yield { type: "tool_call", call: { id: "1", name: "get_weather", args: { city: "Hospet" } } };
      else yield { type: "text", text: "Sunny" };
      yield { type: "done", stop: turn === 1 ? "tool_use" : "end", model };
    });
    const twoTurns: Suite = { ...weather, cases: [{ kind: "agent", id: "c", input: "go", mocks: [], expect: { calls: [{ name: "get_weather" }] }, sample: "" }] };
    const result = await runSuite({ suite: twoTurns, targets: [target(p)], sleep: noWait });
    expect(result.t.c).toMatchObject({ steps: 2, answeredBy: "other-lab/spare" });
  });
});

describe("a rate limit", () => {
  it("that is daily is told apart from one that clears in a minute", async () => {
    const daily = await httpError(new Response('{"error":{"message":"Rate limit reached on requests per day (RPD): Limit 100"}}', { status: 429 }), "X");
    const google = await httpError(new Response('[{"error":{"details":[{"quotaId":"GenerateRequestsPerDayPerProjectPerModel-FreeTier"}]}}]', { status: 429 }), "X");
    const router = await httpError(new Response('{"error":{"message":"Rate limit exceeded: free-models-per-day"}}', { status: 429 }), "X");
    const oneModel = await httpError(new Response('{"error":{"message":"Rate limit exceeded: limit_rpd/z-ai/glm-5.3/0b1c. High demand for z-ai/glm-5.3:free on OpenRouter"}}', { status: 429 }), "X");
    const minute = await httpError(new Response('{"error":{"message":"tokens per minute (TPM): Limit 8000"}}', { status: 429 }), "X");
    expect([daily.daily, google.daily, router.daily, oneModel.daily, minute.daily]).toEqual([true, true, true, true, false]);
    expect(daily.message).toContain("Daily limit reached.");
  });
  it("gives the wait from the body when there is no header for it", async () => {
    const long = "x".repeat(600);
    const err = await httpError(new Response(`[{"error":{"message":"${long}","details":[{"@type":"RetryInfo","retryDelay":"34.5s"}]}}]`, { status: 429 }), "X");
    expect(err.retryAfterMs).toBe(34_500);
  });
  it("and any other refusal keeps the service's own reason apart from the rest of its answer", async () => {
    const google = await httpError(new Response('[{"error":{"code":400,"message":"Unknown name \\"x\\"","details":[{"consumer":"projects/1"}]}}]', { status: 400 }), "X");
    const openai = await httpError(new Response('{"error":{"message":"bad field","type":"invalid"}}', { status: 400 }), "X");
    const page = await httpError(new Response("<html>oops</html>", { status: 502 }), "X");
    expect([google.reason, openai.reason, page.reason]).toEqual(['Unknown name "x"', "bad field", undefined]);
  });
  it("that is daily is not tried again", async () => {
    let calls = 0;
    const limited = provider(async function* () {
      calls++;
      throw new ProviderError("X answered 429. Daily limit reached.", 429, undefined, true);
    });
    const result = await runSuite({ suite: text, targets: [target(limited)], sleep: noWait });
    expect(calls).toBe(1);
    expect(result.t.c.status).toBe("error");
  });
});

describe("an answer that never finished", () => {
  const outcome = async (lines: unknown[]) => {
    const fetchMock = vi.fn(async () => sse(lines));
    vi.stubGlobal("fetch", fetchMock);
    const cell = (await runSuite({ suite: text, targets: [target(p)], sleep: noWait })).t.c;
    return { status: cell.status, tries: fetchMock.mock.calls.length };
  };
  const word = { choices: [{ delta: { content: "forty" } }] };
  it("is a failed call, not a wrong answer, when the connection closes early", async () => {
    expect(await outcome([word])).toEqual({ status: "error", tries: 1 });
    expect(await outcome([])).toEqual({ status: "error", tries: 4 });
  });
  it("is a failed call when the service says it ended in an error", async () => {
    expect((await outcome([word, { choices: [{ delta: {}, finish_reason: "error" }] }, "data: [DONE]\n\n"])).status).toBe("error");
  });
  it("is not tried again when a daily limit is reported inside the stream", async () => {
    expect(await outcome([{ error: { code: 429, message: "Rate limit exceeded: free-models-per-day" } }])).toEqual({ status: "error", tries: 1 });
  });
});

describe("a tool call the service itself could not read", () => {
  // The shape Groq documents: a 400 whose body has "failed_generation".
  const failed = {
    error: {
      message: "Invalid tool call generated",
      type: "invalid_request_error",
      failed_generation: { reason: "Tool call arguments are not valid JSON", tool_call_id: "call_abc123", attempted_arguments: "{'city': 'Hospet'}" },
    },
  };
  const score = { pass: false, detail: "Wrote a tool call that could not be read: Tool call arguments are not valid JSON" };
  it("counts against the model, not as a call that failed to run", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(failed, { status: 400 })));
    const result = await runSuite({ suite: weather, targets: [target(p)], sleep: noWait });
    expect(result.t.c.status).toBe("done");
    expect(result.t.c.score).toEqual(score);
    expect(result.t.c.toolCalls[0].args).toEqual({ __invalid_json: "{'city': 'Hospet'}" });
  });
  it("counts the same inside a stream, and is not tried again for a better answer", async () => {
    const fetchMock = vi.fn(async () => sse([failed]));
    vi.stubGlobal("fetch", fetchMock);
    const result = await runSuite({ suite: weather, targets: [target(p)], sleep: noWait });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.t.c.score).toEqual(score);
  });
  it("is understood when the failed text is a plain string", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "Failed to call a function.", failed_generation: "<function=get_weather" } }, { status: 400 })));
    const result = await runSuite({ suite: weather, targets: [target(p)], sleep: noWait });
    expect(result.t.c.score?.detail).toBe("Wrote a tool call that could not be read: Failed to call a function.");
  });
  it("keeps none of the service's own text as the model's when it does not say what the model wrote", async () => {
    const vague = { error: { message: "x", failed_generation: { reason: "Bad call in org_01hx7abc99", tool_call_id: "c1" } } };
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(vague, { status: 400 })));
    const result = await runSuite({ suite: weather, targets: [target(p)], sleep: noWait });
    expect(result.t.c.toolCalls).toEqual([{ id: "c1", name: "", args: { __invalid_json: "" }, unreadable: "Bad call in org_01hx7abc99" }]);
    expect(result.t.c.score?.pass).toBe(false);
  });
  it("ends a case of several turns, because the case can no longer pass", async () => {
    const fetchMock = vi.fn(async () => Response.json(failed, { status: 400 }));
    vi.stubGlobal("fetch", fetchMock);
    const several: Suite = { ...weather, cases: [{ kind: "agent", id: "c", input: "go", mocks: [], expect: { calls: [{ name: "get_weather" }] }, sample: "" }] };
    const result = await runSuite({ suite: several, targets: [target(p)], sleep: noWait });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.t.c.score).toEqual(score);
  });
  it("ends such a case too when the arguments arrived but were not JSON", async () => {
    let turns = 0;
    const p = provider(async function* () {
      turns++;
      yield { type: "tool_call", call: { id: "1", name: "get_weather", args: { __invalid_json: "{oops" } } };
      yield { type: "done", stop: "tool_use" };
    });
    const several: Suite = { ...weather, cases: [{ kind: "agent", id: "c", input: "go", mocks: [], expect: { calls: [{ name: "get_weather" }] }, sample: "" }] };
    const result = await runSuite({ suite: several, targets: [target(p)], sleep: noWait });
    expect(turns).toBe(1);
    expect(result.t.c.score?.detail).toBe("Arguments for get_weather were not valid JSON");
  });
  it("leaves any other refused request as an error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: { message: "bad field" } }, { status: 400 })));
    const result = await runSuite({ suite: weather, targets: [target(p)], sleep: noWait });
    expect(result.t.c.status).toBe("error");
  });
});

describe("fields a service adds to a tool call", () => {
  // Gemini 3 and 4 refuse the next turn unless the signature comes back exactly as it was sent.
  it("are sent back unchanged on the next turn, whatever they are called", async () => {
    const extra = { extra_content: { google: { thought_signature: "sig-1" } } };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sse([
          { choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", ...extra, function: { name: "get_weather", arguments: '{"city":' } }] } }] },
          { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '"Hospet"}' } }] } }] },
          "data: [DONE]\n\n",
        ]),
      ),
    );
    const [, event] = await ask({ tools: weather.tools });
    expect(event).toEqual({ type: "tool_call", call: { id: "c1", name: "get_weather", args: { city: "Hospet" }, extra } });

    const fetchMock = vi.fn(async () => sse(["data: [DONE]\n\n"]));
    vi.stubGlobal("fetch", fetchMock);
    await ask({ messages: [{ role: "assistant", content: "", toolCalls: [event.type === "tool_call" ? event.call : never()] }] });
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.messages[0].tool_calls[0]).toEqual({ ...extra, id: "c1", type: "function", function: { name: "get_weather", arguments: '{"city":"Hospet"}' } });
  });
});
function never(): never {
  throw new Error("expected a tool call");
}

describe("scoring a kept answer again", () => {
  const run = (chat: Provider["chat"], suite = text) => runSuite({ suite, targets: [target(provider(chat))], sleep: noWait }).then((r) => r.t.c);
  it("gives the same score, or the new one when the check changed", async () => {
    const cell = await run(async function* () {
      yield { type: "text", text: "forty-three" };
      yield { type: "done", stop: "end" };
    });
    expect(cell.score?.pass).toBe(false);
    expect(scoreCell(text, text.cases[0], cell)).toEqual(cell.score);
    const looser: Suite = { ...text, cases: [{ kind: "text", id: "c", input: "q", check: { type: "any_of", values: ["43", "forty-three"] }, sample: "43" }] };
    expect(scoreCell(looser, looser.cases[0], cell).pass).toBe(true);
  });
  it("remembers a refusal", async () => {
    const cell = await run(async function* () {
      yield { type: "done", stop: "refusal" };
    });
    expect(scoreCell(text, text.cases[0], cell).detail).toBe("The model declined to answer");
  });
  it("remembers that the model ran out of turns", async () => {
    const loop: Suite = {
      ...weather,
      cases: [{ kind: "agent", id: "c", input: "go", mocks: [], maxSteps: 2, expect: { calls: [{ name: "get_weather" }], allowExtra: true }, sample: "" }],
    };
    const cell = await run(async function* () {
      yield { type: "tool_call", call: { id: "1", name: "get_weather", args: { city: "Hospet" } } };
      yield { type: "done", stop: "tool_use" };
    }, loop);
    expect(cell.score?.detail).toBe("Did not finish within 2 turns");
    expect(scoreCell(loop, loop.cases[0], cell)).toEqual(cell.score);
  });
});
