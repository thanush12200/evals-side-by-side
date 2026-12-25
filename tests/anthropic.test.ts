import { afterEach, describe, expect, it, vi } from "vitest";
import type { StreamEvent } from "@/core/types";
import { anthropic, split } from "@/providers/anthropic";

describe("anthropic message mapping", () => {
  it("lifts system messages out and keeps the rest in order", () => {
    const { system, rest } = split([
      { role: "system", content: "Be brief." },
      { role: "user", content: "hi" },
    ]);
    expect(system).toBe("Be brief.");
    expect(rest).toEqual([{ role: "user", content: "hi" }]);
  });

  it("turns tool calls into tool_use blocks and groups their results into one user message", () => {
    const { rest } = split([
      { role: "user", content: "weather in two cities?" },
      {
        role: "assistant",
        content: "Checking.",
        toolCalls: [
          { id: "a", name: "get_weather", args: { city: "Hospet" } },
          { id: "b", name: "get_weather", args: { city: "Mysuru" } },
        ],
      },
      { role: "tool", content: "31 C", toolCallId: "a" },
      { role: "tool", content: "27 C", toolCallId: "b" },
    ]);
    expect(rest[1]).toEqual({
      role: "assistant",
      content: [
        { type: "text", text: "Checking." },
        { type: "tool_use", id: "a", name: "get_weather", input: { city: "Hospet" } },
        { type: "tool_use", id: "b", name: "get_weather", input: { city: "Mysuru" } },
      ],
    });
    // Both results must go back together, or the model learns to stop calling tools in parallel.
    expect(rest).toHaveLength(3);
    expect(rest[2]).toEqual({
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "a", content: "31 C" },
        { type: "tool_result", tool_use_id: "b", content: "27 C" },
      ],
    });
  });

  it("has no system when none was given", () => {
    expect(split([{ role: "user", content: "hi" }]).system).toBeUndefined();
  });
});

describe("anthropic.chat", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("gives the text, the calls, the usage and the name of the model that answered", async () => {
    const events = [
      { type: "message_start", message: { id: "m1", type: "message", role: "assistant", model: "claude-test-1", content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 12, output_tokens: 1 } } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Let me look." } },
      { type: "content_block_stop", index: 0 },
      { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "tu1", name: "get_weather", input: {} } },
      { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"city":"Hospet"}' } },
      { type: "content_block_stop", index: 1 },
      { type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 20 } },
      { type: "message_stop" },
    ];
    const body = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } })));
    const out: StreamEvent[] = [];
    for await (const e of anthropic.chat({ model: "claude-test", messages: [{ role: "user", content: "hi" }] }, "not-a-real-key", new AbortController().signal)) out.push(e);
    expect(out).toEqual([
      { type: "text", text: "Let me look." },
      { type: "tool_start" },
      { type: "tool_call", call: { id: "tu1", name: "get_weather", args: { city: "Hospet" } } },
      { type: "usage", usage: { inputTokens: 12, outputTokens: 20 } },
      { type: "done", stop: "tool_use", model: "claude-test-1" },
    ]);
  });
});
