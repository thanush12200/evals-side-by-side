import { afterEach, describe, expect, it, vi } from "vitest";
import type { StreamEvent } from "@/core/types";
import { openAICompat } from "@/providers/openai-compat";
import { sseData } from "@/providers/sse";

function sse(chunks: string[]): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(ctl) {
      for (const c of chunks) ctl.enqueue(enc.encode(c));
      ctl.close();
    },
  });
  return new Response(body, { status: 200 });
}

const line = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;

async function collect(it: AsyncIterable<StreamEvent>): Promise<StreamEvent[]> {
  const out: StreamEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

afterEach(() => vi.unstubAllGlobals());

describe("sseData", () => {
  it("joins a payload that arrives split across network chunks", async () => {
    const out: string[] = [];
    for await (const d of sseData(sse(['data: {"a"', ':1}\n\ndata: [DO', "NE]\n\n"]))) out.push(d);
    expect(out).toEqual(['{"a":1}', "[DONE]"]);
  });
});

describe("openAICompat", () => {
  const p = openAICompat({ id: "x", label: "X", baseUrl: "https://example.test/v1" });

  it("streams text, then usage, then done", async () => {
    const fetchMock = vi.fn(async () =>
      sse([
        line({ choices: [{ delta: { content: "Hel" } }] }),
        line({ choices: [{ delta: { content: "lo" }, finish_reason: "stop" }] }),
        line({ choices: [], usage: { prompt_tokens: 7, completion_tokens: 2 } }),
        "data: [DONE]\n\n",
      ]),
    );
    vi.stubGlobal("fetch", fetchMock);
    const events = await collect(p.chat({ model: "m", messages: [{ role: "user", content: "hi" }] }, "k", new AbortController().signal));
    expect(events).toEqual([
      { type: "text", text: "Hel" },
      { type: "text", text: "lo" },
      { type: "usage", usage: { inputTokens: 7, outputTokens: 2 } },
      { type: "done", stop: "end" },
    ]);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://example.test/v1/chat/completions");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer k");
    expect(JSON.parse(init.body as string)).toMatchObject({ model: "m", stream: true, max_tokens: 4096 });
  });

  it("puts a tool call back together from its pieces", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sse([
          line({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "get_weather", arguments: '{"ci' } }] } }] }),
          line({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'ty":"Hospet"}' } }] } }] }),
          line({ choices: [{ delta: {}, finish_reason: "tool_calls" }] }),
          "data: [DONE]\n\n",
        ]),
      ),
    );
    const events = await collect(
      p.chat(
        { model: "m", messages: [{ role: "user", content: "weather?" }], tools: [{ name: "get_weather", description: "d", parameters: { type: "object" } }] },
        "k",
        new AbortController().signal,
      ),
    );
    expect(events).toEqual([
      { type: "tool_start" },
      { type: "tool_call", call: { id: "c1", name: "get_weather", args: { city: "Hospet" } } },
      { type: "done", stop: "tool_use" },
    ]);
  });

  /** The calls that come out when these pieces go in, one piece at a time. */
  async function callsFrom(pieces: object[]) {
    vi.stubGlobal("fetch", vi.fn(async () => sse([...pieces.map((piece) => line({ choices: [{ delta: { tool_calls: [piece] } }] })), "data: [DONE]\n\n"])));
    const events = await collect(p.chat({ model: "m", messages: [] }, "k", new AbortController().signal));
    return events.flatMap((e) => (e.type === "tool_call" ? [e.call] : []));
  }

  describe("one tool call", () => {
    const start = { index: 0, id: "a", function: { name: "get_weather", arguments: "" } };
    it.each<[string, object[]]>([
      // Recorded from OpenRouter in front of Novita.
      ["the id and the name on every piece", [start, { index: 0, id: "a", function: { name: "get_weather", arguments: '{"city":' } }, { index: 0, id: "a", function: { name: "get_weather", arguments: '"Hubballi"}' } }]],
      // Reported for Nemotron.
      ["the name again before the arguments", [start, { index: 0, function: { name: "get_weather", arguments: '{"city":' } }, { index: 0, function: { arguments: '"Hubballi"}' } }]],
      ["the name again among the arguments", [start, { index: 0, id: null, function: { name: "get_weather", arguments: '{"city":' } }, { index: 0, id: null, function: { name: "get_weather", arguments: '"Hubballi"}' } }]],
      ["the name again after the arguments", [start, { index: 0, function: { arguments: '{"city":"Hubballi"}' } }, { index: 0, function: { name: "get_weather", arguments: "" } }]],
      ["the name again with another id", [start, { index: 0, id: "b", function: { name: "get_weather", arguments: '{"city":"Hubballi"}' } }]],
      ["another id and the name on every piece", [start, { index: 0, id: "b", function: { name: "get_weather", arguments: '{"city":' } }, { index: 0, id: "c", function: { name: "get_weather", arguments: '"Hubballi"}' } }]],
      ["the name after the id", [{ index: 0, id: "a", function: { arguments: "" } }, { index: 0, id: "a", function: { name: "get_weather", arguments: "{" } }, { index: 0, function: { arguments: '"city":"Hubballi"}' } }]],
      ["the name in two parts", [{ index: 0, id: "a", function: { name: "get_" } }, { index: 0, function: { name: "weather" } }, { index: 0, function: { arguments: '{"city":"Hubballi"}' } }]],
      ["a number that is null", [{ ...start, index: null }, { index: null, function: { arguments: '{"city":"Hubballi"}' } }]],
    ])("stays one call when it comes with %s", async (_how, pieces) => {
      expect((await callsFrom(pieces)).map((c) => [c.name, c.args])).toEqual([["get_weather", { city: "Hubballi" }]]);
    });
  });

  describe("two tool calls in one answer", () => {
    const start = { name: "get_weather", arguments: "" };
    const one = { arguments: '{"city":"Hubballi"}' };
    const two = { arguments: '{"city":"Mangaluru"}' };
    const whole = (f: { arguments: string }) => ({ ...start, ...f });
    it.each<[string, object[]]>([
      ["numbered and in pieces, as the format says", [{ index: 0, id: "a", function: start }, { index: 0, function: one }, { index: 1, id: "b", function: start }, { index: 1, function: two }]],
      ["in pieces that each have a new id", [{ index: 0, id: "a", function: start }, { index: 0, id: "b", function: one }, { index: 1, id: "c", function: start }, { index: 1, id: "d", function: two }]],
      ["in pieces with no numbers", [{ id: "a", function: start }, { function: one }, { id: "b", function: start }, { function: two }]],
      ["whole, with ids but no numbers", [{ id: "a", function: whole(one) }, { id: "b", function: whole(two) }]],
      ["whole, both with the number 0", [{ index: 0, id: "a", function: whole(one) }, { index: 0, id: "b", function: whole(two) }]],
      ["whole, with nothing to tell them apart", [{ function: whole(one) }, { function: whole(two) }]],
      ["numbered, with the name on every piece", [{ index: 0, id: "a", function: start }, { index: 0, function: whole(one) }, { index: 1, id: "b", function: start }, { index: 1, function: whole(two) }]],
      ["both with the number 0, and with the name on every piece", [{ index: 0, id: "a", function: start }, { index: 0, id: "a", function: whole(one) }, { index: 0, id: "b", function: start }, { index: 0, id: "b", function: whole(two) }]],
      ["with the first number left out", [{ id: "a", function: start }, { function: one }, { index: 1, id: "b", function: start }, { index: 1, function: two }]],
    ])("are kept apart when they come %s", async (_how, pieces) => {
      const calls = await callsFrom(pieces);
      expect(calls.map((c) => [c.name, c.args])).toEqual([
        ["get_weather", { city: "Hubballi" }],
        ["get_weather", { city: "Mangaluru" }],
      ]);
      expect(new Set(calls.map((c) => c.id)).size).toBe(2);
    });

    it("are kept apart by their numbers when the service gives both the same id", async () => {
      const calls = await callsFrom([{ index: 0, id: "x", function: whole(one) }, { index: 1, id: "x", function: whole(two) }]);
      expect(calls.map((c) => c.args)).toEqual([{ city: "Hubballi" }, { city: "Mangaluru" }]);
    });
  });

  it("says so when a tool call was cut off at the token limit", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => sse([line({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "f", arguments: '{"ci' } }] }, finish_reason: "length" }] }), "data: [DONE]\n\n"])),
    );
    const events = await collect(p.chat({ model: "m", messages: [] }, "k", new AbortController().signal));
    expect(events.at(-1)).toEqual({ type: "done", stop: "length" });
  });

  it("counts tokens once when every piece repeats the total so far", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        sse([
          line({ choices: [{ delta: { content: "Hel" } }], usage: { prompt_tokens: 7, completion_tokens: 1 } }),
          line({ choices: [{ delta: { content: "lo" }, finish_reason: "stop" }], usage: { prompt_tokens: 7, completion_tokens: 2 } }),
          "data: [DONE]\n\n",
        ]),
      ),
    );
    const events = await collect(p.chat({ model: "m", messages: [] }, "k", new AbortController().signal));
    expect(events.filter((e) => e.type === "usage")).toEqual([{ type: "usage", usage: { inputTokens: 7, outputTokens: 2 } }]);
  });

  it("keeps arguments that are not valid JSON so they can be reported", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => sse([line({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "f", arguments: "{oops" } }] } }] }), "data: [DONE]\n\n"])),
    );
    const events = await collect(p.chat({ model: "m", messages: [] }, "k", new AbortController().signal));
    expect(events).toContainEqual({ type: "tool_call", call: { id: "c1", name: "f", args: { __invalid_json: "{oops" } } });
  });

  it("sends earlier tool calls and their results back in the wire format", async () => {
    const fetchMock = vi.fn(async () => sse(["data: [DONE]\n\n"]));
    vi.stubGlobal("fetch", fetchMock);
    await collect(
      p.chat(
        {
          model: "m",
          messages: [
            { role: "user", content: "weather?" },
            { role: "assistant", content: "", toolCalls: [{ id: "c1", name: "get_weather", args: { city: "Hospet" } }] },
            { role: "tool", content: "31 C", toolCallId: "c1" },
          ],
        },
        "k",
        new AbortController().signal,
      ),
    );
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.messages[1]).toEqual({
      role: "assistant",
      content: null,
      tool_calls: [{ id: "c1", type: "function", function: { name: "get_weather", arguments: '{"city":"Hospet"}' } }],
    });
    expect(body.messages[2]).toEqual({ role: "tool", tool_call_id: "c1", content: "31 C" });
  });

  it("turns a refused key into a readable error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("bad key", { status: 401 })));
    await expect(collect(p.chat({ model: "m", messages: [] }, "k", new AbortController().signal))).rejects.toThrow(/401.*key was refused/);
  });

  it("lists models with prices when the service gives them", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ data: [{ id: "b/model", name: "B", pricing: { prompt: "0.000002", completion: "0.00001" } }, { id: "a/model" }] }),
      ),
    );
    const models = await p.listModels("k");
    expect(models.map((m) => m.id)).toEqual(["a/model", "b/model"]);
    expect(models[1].price?.input).toBeCloseTo(2, 9);
    expect(models[1].price?.output).toBeCloseTo(10, 9);
    expect(models[0].price).toBeUndefined();
  });
});
