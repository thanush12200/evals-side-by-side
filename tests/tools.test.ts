import { beforeAll, describe, expect, it } from "vitest";
import type { Msg, Provider, StreamEvent, ToolCall, ToolDef } from "@/core/types";
import { demo, setDemoDelay } from "@/providers/demo";
import { runSuite, type Target } from "@/runner";
import { summarise } from "@/runner/summary";
import { scoreCalls, validateArgs } from "@/scorers/tools";
import { BUILTIN_SUITES, toolUse } from "@/suites/builtin";
import { parseSuiteJson } from "@/suites/parse";
import type { Suite } from "@/suites/types";

beforeAll(() => setDemoDelay(0));

const tools: ToolDef[] = [
  {
    name: "get_weather",
    description: "Weather for a city",
    parameters: {
      type: "object",
      properties: { city: { type: "string" }, unit: { type: "string", enum: ["celsius", "fahrenheit"] } },
      required: ["city"],
      additionalProperties: false,
    },
  },
  {
    name: "send_message",
    description: "Send a text message",
    parameters: { type: "object", properties: { to: { type: "string" }, text: { type: "string" } }, required: ["to", "text"], additionalProperties: false },
  },
];

const call = (name: string, args: unknown, id = "c"): ToolCall => ({ id, name, args });

describe("validateArgs", () => {
  const schema = tools[0].parameters;
  it("accepts arguments that fit", () => {
    expect(validateArgs(schema, { city: "Hospet", unit: "celsius" })).toEqual([]);
  });
  it("names a missing required field, a wrong type, a value outside the list and an unknown field", () => {
    expect(validateArgs(schema, {})).toEqual(['"city" is required']);
    expect(validateArgs(schema, { city: 5 })).toEqual(['"city" should be a string']);
    expect(validateArgs(schema, { city: "x", unit: "kelvin" })).toEqual(['"unit" should be one of celsius, fahrenheit']);
    expect(validateArgs(schema, { city: "x", when: "now" })).toEqual(['"when" is not a field of this tool']);
  });
  it("checks nested objects, lists and whole numbers", () => {
    const s = { type: "object", properties: { items: { type: "array", items: { type: "object", properties: { qty: { type: "integer" } }, required: ["qty"] } } } };
    expect(validateArgs(s, { items: [{ qty: 2 }] })).toEqual([]);
    expect(validateArgs(s, { items: [{ qty: 2.5 }, {}] })).toEqual(['"items[0].qty" should be a whole number', '"items[1].qty" is required']);
    expect(validateArgs(s, { items: "none" })).toEqual(['"items" should be a list']);
  });
  it("rejects arguments that are not an object", () => {
    expect(validateArgs(schema, "Hospet")).toEqual(["the arguments should be an object"]);
  });
});

describe("scoreCalls", () => {
  const want = { calls: [{ name: "get_weather", args: { city: "Hospet" } }] };
  it("passes the right tool with the right arguments, ignoring case and extra allowed fields", () => {
    expect(scoreCalls([call("get_weather", { city: "hospet", unit: "celsius" })], want, tools)).toEqual({ pass: true, detail: "Called get_weather with the right arguments" });
  });
  it("says which argument is wrong", () => {
    expect(scoreCalls([call("get_weather", { city: "Hampi" })], want, tools)).toEqual({ pass: false, detail: 'Wrong arguments for get_weather: "city" should be "Hospet", got "Hampi"' });
  });
  it("fails when the tool was not called or a different one was", () => {
    expect(scoreCalls([], want, tools).detail).toBe("Did not call get_weather");
    expect(scoreCalls([call("send_message", { to: "a", text: "b" })], want, tools).detail).toBe("Did not call get_weather");
  });
  it("fails a call to a tool that does not exist", () => {
    expect(scoreCalls([call("lookup_weather", { city: "Hospet" })], want, tools).detail).toBe("Called a tool that does not exist: lookup_weather");
  });
  it("fails arguments that do not fit the tool's schema, even if the expected ones match", () => {
    expect(scoreCalls([call("get_weather", { city: "Hospet", unit: "kelvin" })], want, tools).detail).toBe('Arguments for get_weather do not fit the tool: "unit" should be one of celsius, fahrenheit');
  });
  it("fails arguments that were not valid JSON", () => {
    expect(scoreCalls([call("get_weather", { __invalid_json: "{oops" })], want, tools).detail).toBe("Arguments for get_weather were not valid JSON");
  });
  it("fails an extra call unless extras are allowed", () => {
    const actual = [call("get_weather", { city: "Hospet" }, "a"), call("get_weather", { city: "Mysuru" }, "b")];
    expect(scoreCalls(actual, want, tools).detail).toBe("Made a call that was not needed: get_weather");
    expect(scoreCalls(actual, { ...want, allowExtra: true }, tools).pass).toBe(true);
  });
  it("can allow extra lookups while still failing an extra change, even a repeat of the right one", () => {
    const marked = [{ ...tools[0], readOnly: true }, tools[1]];
    const send = { calls: [{ name: "send_message", args: { to: "Meera" } }], allowExtra: "reads" as const };
    const message = call("send_message", { to: "Meera", text: "hi" }, "a");
    expect(scoreCalls([call("get_weather", { city: "Hospet" }, "b"), message], send, marked).pass).toBe(true);
    expect(scoreCalls([message, { ...message, id: "c" }], send, marked).detail).toBe("Made a call that was not needed: send_message");
  });
  it("checks an argument whose wording can vary with the same checks as an answer", () => {
    const say = { calls: [{ name: "send_message", args: { to: "Meera" }, check: { text: { type: "contains" as const, value: "tomorrow" } } }] };
    expect(scoreCalls([call("send_message", { to: "Meera", text: "It comes Tomorrow!" })], say, tools).pass).toBe(true);
    expect(scoreCalls([call("send_message", { to: "Meera", text: "It comes soon." })], say, tools).detail).toBe('Wrong arguments for send_message: "text" was "It comes soon.". Does not contain "tomorrow"');
    expect(scoreCalls([call("send_message", { to: "Ravi", text: "tomorrow" })], say, tools).detail).toBe('Wrong arguments for send_message: "to" should be "Meera", got "Ravi"');
  });
  it("says in words what a pattern wants of an argument, also of one that may be left out", () => {
    const celsius = { calls: [{ name: "get_weather", args: { city: "Hospet" }, check: { unit: { type: "regex" as const, pattern: "^(?:nothing|celsius)$", means: "celsius if given" } } }] };
    expect(scoreCalls([call("get_weather", { city: "Hospet" })], celsius, tools).pass).toBe(true);
    expect(scoreCalls([call("get_weather", { city: "Hospet", unit: "fahrenheit" })], celsius, tools).detail).toBe('Wrong arguments for get_weather: "unit" should be celsius if given, got "fahrenheit"');
  });
  it("accepts parallel calls in any order by default, and checks order when asked", () => {
    const both = { calls: [{ name: "get_weather", args: { city: "Hospet" } }, { name: "get_weather", args: { city: "Mysuru" } }] };
    const swapped = [call("get_weather", { city: "Mysuru" }, "a"), call("get_weather", { city: "Hospet" }, "b")];
    expect(scoreCalls(swapped, both, tools)).toEqual({ pass: true, detail: "Made the 2 expected calls" });
    expect(scoreCalls(swapped, { ...both, order: "strict" }, tools).detail).toBe("Calls were made in the wrong order");
  });
  it("passes when no tool was needed and none was called", () => {
    expect(scoreCalls([], { calls: [] }, tools)).toEqual({ pass: true, detail: "Answered without a tool, as expected" });
    expect(scoreCalls([call("get_weather", { city: "x" })], { calls: [] }, tools).detail).toBe("Called get_weather when no tool was needed");
  });
});

/** A provider that plays a fixed list of turns and records the conversation it was sent each time. */
function scripted(turns: Array<{ thoughts?: string; text?: string; calls?: ToolCall[] }>, seen: Msg[][] = []): Provider {
  let i = 0;
  return {
    id: "s",
    label: "S",
    needsKey: false,
    listModels: async () => [],
    async *chat(req): AsyncIterable<StreamEvent> {
      seen.push(req.messages.map((m) => ({ ...m })));
      const turn = turns[Math.min(i++, turns.length - 1)];
      if (turn.thoughts) yield { type: "thoughts", text: turn.thoughts };
      if (turn.text) yield { type: "text", text: turn.text };
      for (const c of turn.calls ?? []) yield { type: "tool_call", call: c };
      yield { type: "usage", usage: { inputTokens: 10, outputTokens: 5 } };
      yield { type: "done", stop: turn.calls?.length ? "tool_use" : "end" };
    },
  };
}
const target = (p: Provider): Target => ({ id: "t", provider: p, model: "m", label: "t", price: { input: 1, output: 1 } });

const suite: Suite = {
  id: "s",
  name: "S",
  description: "",
  tools,
  cases: [
    { kind: "tool", id: "one", input: "Weather in Hospet?", expect: { calls: [{ name: "get_weather", args: { city: "Hospet" } }] }, sample: "" },
    {
      kind: "agent",
      id: "two",
      input: "Tell Meera the weather in Hospet.",
      mocks: [{ name: "get_weather", args: { city: "Hospet" }, result: "31 C, clear" }, { name: "send_message", result: "sent" }],
      expect: { calls: [{ name: "get_weather", args: { city: "Hospet" } }, { name: "send_message", args: { to: "Meera" } }], order: "strict", final: { type: "contains", value: "sent" } },
      sample: "Message sent to Meera.",
    },
  ],
};

describe("runner with tools", () => {
  it("scores a single tool call and does not run a second turn", async () => {
    const seen: Msg[][] = [];
    const p = scripted([{ calls: [call("get_weather", { city: "Hospet" })] }], seen);
    const result = await runSuite({ suite: { ...suite, cases: [suite.cases[0]] }, targets: [target(p)] });
    expect(seen).toHaveLength(1);
    expect(result.t.one.score).toEqual({ pass: true, detail: "Called get_weather with the right arguments" });
    expect(result.t.one.toolCalls).toHaveLength(1);
  });

  it("checks the answer too when a tool case asks for it, so a useless reply to a no-tool question fails", async () => {
    const noTool: Suite = {
      ...suite,
      cases: [{ kind: "tool", id: "sum", input: "What is 12 times 12?", expect: { calls: [], final: { type: "contains", value: "144" } }, sample: "144" }],
    };
    const shrug = await runSuite({ suite: noTool, targets: [target(scripted([{ text: "I am not sure." }]))] });
    expect(shrug.t.sum.score).toEqual({ pass: false, detail: 'Answered without a tool, as expected, but the answer was not right: Does not contain "144"' });
    const right = await runSuite({ suite: noTool, targets: [target(scripted([{ text: "It is 144." }]))] });
    expect(right.t.sum.score).toEqual({ pass: true, detail: "Answered without a tool, as expected, and the answer passes" });
    const called = await runSuite({ suite: noTool, targets: [target(scripted([{ calls: [call("get_weather", { city: "x" })] }]))] });
    expect(called.t.sum.score?.detail).toBe("Called get_weather when no tool was needed");
  });

  it("walks an agent task: feeds each mocked result back and scores the path and the final answer", async () => {
    const seen: Msg[][] = [];
    const p = scripted(
      [
        { calls: [call("get_weather", { city: "Hospet" }, "a")] },
        { text: "Sending.", calls: [call("send_message", { to: "Meera", text: "31 C, clear" }, "b")] },
        { text: "Message sent to Meera." },
      ],
      seen,
    );
    const result = await runSuite({ suite: { ...suite, cases: [suite.cases[1]] }, targets: [target(p)] });
    expect(seen).toHaveLength(3);
    // The second request carries the first call and its mocked result.
    expect(seen[1].slice(-2)).toEqual([
      { role: "assistant", content: "", toolCalls: [call("get_weather", { city: "Hospet" }, "a")] },
      { role: "tool", content: "31 C, clear", toolCallId: "a" },
    ]);
    expect(seen[2][seen[2].length - 1]).toEqual({ role: "tool", content: "sent", toolCallId: "b" });
    const cell = result.t.two;
    expect(cell.score).toEqual({ pass: true, detail: "Made the 2 expected calls and gave a passing final answer" });
    expect(cell.output).toBe("Message sent to Meera.");
    expect(cell.steps).toBe(3);
    // Tokens and cost add up across the three turns.
    expect(cell.usage).toEqual({ inputTokens: 30, outputTokens: 15 });
    expect(cell.cost).toBeCloseTo(45 / 1_000_000, 12);
  });

  it("hands a model its thoughts back with its calls, and never takes them for its answer", async () => {
    const seen: Msg[][] = [];
    const p = scripted([{ thoughts: "First the weather.", calls: [call("get_weather", { city: "Hospet" }, "a")] }, { thoughts: "It was sent." }], seen);
    let time = 0;
    const now = () => (time += 10);
    const result = await runSuite({ suite: { ...suite, cases: [suite.cases[1]] }, targets: [target(p)], now });
    expect(seen[1].at(-2)).toMatchObject({ role: "assistant", content: "", thoughts: "First the weather." });
    expect(result.t.two.output).toBe("");
    // The clock is read at the start of the case, at the start of the turn and at the first piece of the answer, which is the call.
    expect(result.t.two.firstTokenMs).toBe(10);
  });

  it("forgets what a model thought in a try that broke off", async () => {
    const seen: Msg[][] = [];
    const p = scripted([{ thoughts: "First the weather.", calls: [call("get_weather", { city: "Hospet" }, "a")] }, { text: "sent" }], seen);
    let tries = 0;
    const breaksOff: Provider = {
      ...p,
      async *chat(...request) {
        if (++tries > 1) return yield* p.chat(...request);
        yield { type: "thoughts", text: "Let me" };
        throw new TypeError("terminated");
      },
    };
    await runSuite({ suite: { ...suite, cases: [suite.cases[1]] }, targets: [target(breaksOff)], sleep: async () => {} });
    expect(seen[1].at(-2)).toMatchObject({ role: "assistant", thoughts: "First the weather." });
  });

  it("tells the model when it calls a tool with arguments no mock covers", async () => {
    const seen: Msg[][] = [];
    const p = scripted([{ calls: [call("get_weather", { city: "Hampi" }, "a")] }, { text: "done" }], seen);
    await runSuite({ suite: { ...suite, cases: [suite.cases[1]] }, targets: [target(p)] });
    expect(seen[1][seen[1].length - 1].content).toMatch(/no result is available/i);
  });

  it("fails the path with its reason even when the final answer passes", async () => {
    const p = scripted([{ calls: [call("send_message", { to: "Meera", text: "hot" }, "a")] }, { text: "sent" }]);
    const result = await runSuite({ suite: { ...suite, cases: [suite.cases[1]] }, targets: [target(p)] });
    expect(result.t.two.score).toEqual({ pass: false, detail: "Did not call get_weather" });
  });

  it("fails a right path with a wrong final answer", async () => {
    const p = scripted([
      { calls: [call("get_weather", { city: "Hospet" }, "a")] },
      { calls: [call("send_message", { to: "Meera", text: "x" }, "b")] },
      { text: "I could not do that." },
    ]);
    const result = await runSuite({ suite: { ...suite, cases: [suite.cases[1]] }, targets: [target(p)] });
    expect(result.t.two.score).toEqual({ pass: false, detail: 'The calls were right, but the final answer was not: Does not contain "sent"' });
  });

  it("stops a model that never stops calling tools", async () => {
    const p = scripted([{ calls: [call("get_weather", { city: "Hospet" }, "a")] }]);
    const result = await runSuite({ suite: { ...suite, cases: [{ ...suite.cases[1], maxSteps: 4 } as Suite["cases"][number]] }, targets: [target(p)] });
    expect(result.t.two.steps).toBe(4);
    expect(result.t.two.score).toEqual({ pass: false, detail: "Did not finish within 4 turns" });
  });
});

describe("built-in tool-use set", () => {
  it("is listed and every expected call fits its tool's schema", () => {
    expect(BUILTIN_SUITES).toContain(toolUse);
    for (const c of toolUse.cases) {
      if (c.kind === "text" || c.kind === "order") continue;
      for (const e of c.expect.calls) {
        const tool = toolUse.tools?.find((t: ToolDef) => t.name === e.name);
        expect(tool, `${c.id}: ${e.name}`).toBeDefined();
        // Expected arguments are partial, so only type and unknown-field problems count here.
        const problems = validateArgs(tool!.parameters, e.args ?? {}).filter((p) => !p.endsWith("is required"));
        expect(problems, c.id).toEqual([]);
      }
      if (c.kind === "agent") {
        for (const m of c.mocks) expect(toolUse.tools?.some((t: ToolDef) => t.name === m.name), `${c.id}: mock ${m.name}`).toBe(true);
      }
    }
  });

  it("is passed in full by a model that does everything right, and the demo models differ on it", async () => {
    const mk = (model: string): Target => ({ id: model, provider: demo, model, label: model });
    const targets = [mk("demo-careful"), mk("demo-guesser")];
    const s = summarise(await runSuite({ suite: toolUse, targets }), toolUse, targets);
    expect(s[0].scored).toBe(toolUse.cases.length);
    expect(s[0].errors).toBe(0);
    expect(s[0].passes).toBeGreaterThan(s[1].passes);
  });
});

describe("parsing a test set with tools", () => {
  it("reads tool and agent cases", () => {
    const parsed = parseSuiteJson(JSON.stringify(suite));
    expect(parsed.tools).toHaveLength(2);
    expect(parsed.cases.map((c) => c.kind)).toEqual(["tool", "agent"]);
  });
  it("reads checks on arguments, read-only tools and extra lookups", () => {
    const set = {
      tools: [{ ...tools[0], readOnly: true }, tools[1]],
      cases: [{ kind: "tool", input: "x", expect: { calls: [{ name: "send_message", check: { text: { type: "contains", value: "hi" } } }], allowExtra: "reads" } }],
    };
    const parsed = parseSuiteJson(JSON.stringify(set));
    expect(parsed.tools?.map((t) => t.readOnly)).toEqual([true, undefined]);
    expect(parsed.cases[0]).toMatchObject({ expect: { calls: [{ name: "send_message", check: { text: { type: "contains", value: "hi" } } }], allowExtra: "reads" } });
  });
  it("says what is wrong with them", () => {
    const withExpect = (expect: object, readOnly?: boolean) => JSON.stringify({ tools: [{ ...tools[0], readOnly }], cases: [{ kind: "tool", input: "x", expect }] });
    const name = "get_weather";
    expect(() => parseSuiteJson(withExpect({ calls: [{ name, check: { city: { type: "nope" } } }] }))).toThrow(/Case 1 \(get_weather, city\): check type must be one of/);
    expect(() => parseSuiteJson(withExpect({ calls: [{ name, check: { town: { type: "contains", value: "x" } } }] }))).toThrow(/Case 1: "town" is not an argument of get_weather/);
    expect(() => parseSuiteJson(withExpect({ calls: [{ name }], allowExtra: "some" }))).toThrow(/Case 1: "allowExtra" must be true, false or "reads"/);
    expect(() => parseSuiteJson(withExpect({ calls: [{ name }], allowExtra: "reads" }))).toThrow(/Case 1: "allowExtra": "reads" needs a tool marked "readOnly": true/);
  });
  it("explains what is missing", () => {
    const noTools = { cases: [{ kind: "tool", input: "x", expect: { calls: [] } }] };
    expect(() => parseSuiteJson(JSON.stringify(noTools))).toThrow(/needs a "tools" list/);
    const unknown = { tools, cases: [{ kind: "tool", input: "x", expect: { calls: [{ name: "nope" }] } }] };
    expect(() => parseSuiteJson(JSON.stringify(unknown))).toThrow(/Case 1: expects a call to "nope", which is not in "tools"/);
    const noMocks = { tools, cases: [{ kind: "agent", input: "x", expect: { calls: [] } }] };
    expect(() => parseSuiteJson(JSON.stringify(noMocks))).toThrow(/Case 1: an agent case needs a "mocks" list/);
  });
});
