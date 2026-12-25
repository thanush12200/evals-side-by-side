// Cases in which a message changes a basket.
import { beforeAll, describe, expect, it } from "vitest";
import type { ChatRequest, Provider, StreamEvent, ToolCall, ToolDef } from "@/core/types";
import { demo, setDemoDelay, teachDemo } from "@/providers/demo";
import { startRecording } from "@/recorder/recording";
import { runSuite, scoreCell, type Cell, type Target } from "@/runner";
import { scoreBasket } from "@/scorers/basket";
import { describeCall, describeExpectation, describeStart } from "@/suites/describe";
import { SET_BASKET } from "@/suites/orders";
import { parseSuiteJson, SuiteError } from "@/suites/parse";
import type { Line, OrderCase, Suite } from "@/suites/types";
import { estimateCost, toCsv } from "@/ui/record";

beforeAll(() => setDemoDelay(0));

const lines = (counts: Record<string, number>): Line[] => Object.entries(counts).map(([item_id, quantity]) => ({ item_id, quantity }));
const set = (counts: Record<string, number>): ToolCall => ({ id: "c", name: "set_basket", args: { items: lines(counts) } });

const order = (id: string, input: string, before: Record<string, number>, after: Record<string, number>, says?: string): OrderCase => ({
  kind: "order",
  id,
  input,
  basket: lines(before),
  expect: { basket: lines(after), final: says ? { type: "contains", value: says } : undefined },
  sample: says ? `There is ${says}.` : "Done.",
});
const takeOut = order("take-out", "Take out the bread", { milk: 2, bread: 1 }, { milk: 2 });
const more = order("more", "Make the milk 3", { milk: 2, sugar: 1 }, { milk: 3, sugar: 1 });
const which = order("which", "Send oil", {}, {}, "two oils");
const noCake = order("no-cake", "Two milk and a cake", {}, { milk: 2 }, "no cake");
const suite: Suite = { id: "o", name: "Orders", description: "", system: "You take orders.", tools: [SET_BASKET], cases: [takeOut, more, which, noCake] };

const getPrice: ToolDef = { name: "get_price", description: "", parameters: { type: "object", properties: { item_id: { type: "string" } }, required: ["item_id"] } };
const askPrice: ToolCall = { id: "p", name: "get_price", args: { item_id: "bread" } };

const score = (calls: ToolCall[], c: OrderCase) => scoreBasket(calls, c, [getPrice, ...suite.tools!]);

describe("scoreBasket", () => {
  it("passes a basket that ends up right, however it was written down", () => {
    expect(score([set({ milk: 2 })], takeOut)).toEqual({ pass: true, detail: "The basket is right" });
    expect(score([set({ sugar: 1, milk: 3 })], more).pass).toBe(true);
    expect(score([set({ milk: 2, bread: 0 })], takeOut).pass).toBe(true);
    const twice: ToolCall = { ...set({}), args: { items: [...lines({ milk: 1 }), ...lines({ milk: 1 })] } };
    expect(score([twice], takeOut).pass).toBe(true);
  });

  it("looks at the last call, because each one replaces the basket", () => {
    expect(score([set({}), set({ milk: 2 })], takeOut).pass).toBe(true);
    expect(score([set({ milk: 2 }), set({})], takeOut).pass).toBe(false);
  });

  it("goes by the basket when the test set has other tools too", () => {
    expect(score([set({ milk: 2 }), askPrice], takeOut).pass).toBe(true);
    expect(score([askPrice], takeOut).detail).toBe("Did not change the basket: bread should not be there");
  });

  it("takes no call to mean that the basket stays as it was", () => {
    expect(score([], which)).toEqual({ pass: true, detail: "Left the basket as it was, as expected" });
    expect(score([], takeOut)).toEqual({ pass: false, detail: "Did not change the basket: bread should not be there" });
  });

  it("names every difference", () => {
    expect(score([set({ milk: 1, bread: 1 })], more).detail).toBe("The basket is wrong: milk should be 3, got 1; sugar is missing; bread should not be there");
  });

  it.each([
    ["takes out something the customer did not mention", more, { milk: 3 }, true],
    ["adds something the customer did not mention", more, { milk: 3, sugar: 1, tea: 1 }, true],
    ["picks for a customer who has to be asked", which, { oil: 1 }, true],
    ["gets the number wrong of what the customer did mention", more, { milk: 5, sugar: 1 }, undefined],
    ["leaves in what the customer wanted out", takeOut, { milk: 2, bread: 1 }, undefined],
  ])("says when it %s", (_what, c, after, unasked) => {
    const s = score([set(after)], c);
    expect(s.pass).toBe(false);
    expect(s.unasked).toBe(unasked);
  });

  it("still says so when the answer was cut off", () => {
    const cell = { output: "", toolCalls: [set({ milk: 3, sugar: 1, tea: 1 })], cutOff: true };
    expect(scoreCell(suite, more, cell)).toEqual({ pass: false, detail: "Cut off at the token limit before a passing answer", unasked: true });
  });

  it("fails a call that cannot be used, with the reason", () => {
    expect(score([{ id: "c", name: "add_item", args: {} }], takeOut).detail).toBe("Called a tool that does not exist: add_item");
    expect(score([{ id: "c", name: "set_basket", args: { __invalid_json: "{" } }], takeOut).detail).toBe("Arguments for set_basket were not valid JSON");
    expect(score([{ id: "c", name: "set_basket", args: { items: [{ item_id: "milk", quantity: "2" }] } }], takeOut).detail).toBe(
      'Arguments for set_basket do not fit the tool: "items[0].quantity" should be a whole number',
    );
  });
});

describe("running an order", () => {
  /** A model that plays one list of events per turn and keeps what it was sent. */
  const playing = (...turns: Array<Array<string | ToolCall>>) => {
    const sent: ChatRequest[] = [];
    const provider: Provider = {
      id: "p",
      label: "P",
      needsKey: false,
      listModels: async () => [],
      async *chat(req): AsyncIterable<StreamEvent> {
        const now = turns[sent.length] ?? [];
        sent.push(structuredClone(req));
        for (const e of now) yield typeof e === "string" ? { type: "text", text: e } : { type: "tool_call", call: e };
        yield { type: "done", stop: now.some((e) => typeof e !== "string") ? "tool_use" : "end" };
      },
    };
    const target: Target = { id: "t", provider, model: "m", label: "t" };
    return { sent, run: async (c: OrderCase) => (await runSuite({ suite: { ...suite, cases: [c] }, targets: [target] })).t[c.id] };
  };

  it("shows the model the basket and the message", async () => {
    const full = playing([set({ milk: 2 })]);
    expect((await full.run(takeOut)).score?.pass).toBe(true);
    expect(full.sent[0].messages).toEqual([
      { role: "system", content: "You take orders." },
      { role: "user", content: "Basket now: 2 x milk, 1 x bread\n\nMessage from the customer: Take out the bread" },
    ]);
    const empty = playing(["Which one? There are two oils."]);
    await empty.run(which);
    expect(empty.sent[0].messages[1].content).toBe("Basket now: empty\n\nMessage from the customer: Send oil");
  });

  it("asks once when only the basket counts", async () => {
    const p = playing([set({ milk: 2 })], ["Anything else?"]);
    const cell = await p.run(takeOut);
    expect(p.sent).toHaveLength(1);
    expect(cell).toMatchObject({ steps: 1, score: { pass: true } });
    expect(cell.outOfTurns).toBeUndefined();
  });

  it("gives a model that set the basket one more turn when its reply counts too", async () => {
    const p = playing([set({ milk: 2 })], ["Milk is in. We have no cake."]);
    expect(await p.run(noCake)).toMatchObject({ steps: 2, output: "Milk is in. We have no cake.", score: { pass: true } });
    expect(p.sent[1].messages.slice(2)).toEqual([
      { role: "assistant", content: "", toolCalls: [set({ milk: 2 })] },
      { role: "tool", content: "The basket is set.", toolCallId: "c" },
    ]);
  });

  it("says that the basket is set only to a model that set it", async () => {
    const p = playing([askPrice, set({ milk: 2 })], ["No cake: no cake."]);
    await p.run(noCake);
    expect(p.sent[1].messages.slice(3)).toEqual([
      { role: "tool", content: '{"error":"No result is available for this tool with these arguments."}', toolCallId: "p" },
      { role: "tool", content: "The basket is set.", toolCallId: "c" },
    ]);
  });

  it("counts what was said in either turn, since the customer reads both", async () => {
    const early = await playing(["We have no cake.", set({ milk: 2 })], ["Anything else?"]).run(noCake);
    expect(early).toMatchObject({ output: "We have no cake.\n\nAnything else?", score: { pass: true } });
    const never = await playing([set({ milk: 2 })], ["Your basket is ready."]).run(noCake);
    expect(never.score).toEqual({ pass: false, detail: 'The basket is right, but the answer was not right: Does not contain "no cake"' });
  });

  it("does not ask again when the first turn made no call", async () => {
    const p = playing(["Which one? There are two oils."], ["never reached"]);
    expect((await p.run(which)).score?.pass).toBe(true);
    expect(p.sent).toHaveLength(1);
  });

  it("goes by the last basket when the second turn sets it again", async () => {
    const cell = await playing([set({ milk: 1 })], ["No cake, sorry: no cake.", set({ milk: 2 })]).run(noCake);
    expect(cell.score?.pass).toBe(true);
    expect(cell.outOfTurns).toBeUndefined();
  });

  it("works with the demo models", async () => {
    const targets: Target[] = [{ id: "d", provider: demo, model: "demo-careful", label: "d" }];
    const parsed = parseSuiteJson(JSON.stringify({ cases: suite.cases }));
    teachDemo(parsed.cases);
    const { d } = await runSuite({ suite: parsed, targets });
    expect(Object.values(d).filter((c) => c.score?.pass).length).toBeGreaterThanOrEqual(3);
  });
});

describe("describing an order", () => {
  it("says what the basket is and should be", () => {
    expect(describeStart(takeOut)).toBe("Basket now: 2 x milk, 1 x bread");
    expect(describeStart(which)).toBeUndefined();
    expect(describeExpectation(takeOut)).toBe("a basket of 2 x milk");
    expect(describeExpectation(which)).toBe('an empty basket, and an answer that contains "two oils"');
  });
  it("puts the basket into the spreadsheet along with the message", () => {
    const cell: Cell = { caseId: "take-out", targetId: "t", status: "done", output: "", toolCalls: [set({ milk: 2 })] };
    const csv = toCsv(suite, [{ id: "t", label: "T", provider: "p", model: "m", settings: { maxTokens: 100 } }], { t: { "take-out": cell } });
    expect(csv).toContain('"Basket now: 2 x milk, 1 x bread\n\nMessage from the customer: Take out the bread"');
  });
  it("says in the spreadsheet as well when something changed that nobody asked for", () => {
    const csvOf = (basket: Record<string, number>) => {
      const cell: Cell = { caseId: "take-out", targetId: "t", status: "done", output: "", toolCalls: [set(basket)] };
      return toCsv(suite, [{ id: "t", label: "T", provider: "p", model: "m", settings: { maxTokens: 100 } }], { t: { "take-out": { ...cell, score: scoreCell(suite, takeOut, cell) } } });
    };
    expect(csvOf({})).toContain("status,pass,cut_off,unasked,reason");
    expect(csvOf({ bread: 1 })).toContain(",done,false,,true,");
    expect(csvOf({ milk: 2 })).toContain(",done,true,,,");
  });
  it("shows a call as the basket it sets, and any other call as it came", () => {
    expect(describeCall({ name: "set_basket", args: { items: lines({ milk: 2, bread: 1 }) } })).toBe("set_basket(2 x milk, 1 x bread)");
    expect(describeCall({ name: "set_basket", args: { items: [] } })).toBe("set_basket(empty)");
    expect(describeCall({ name: "set_basket", args: { items: "milk" } })).toBe('set_basket(items: "milk")');
    expect(describeCall({ name: "set_basket", args: {} })).toBe("set_basket()");
  });
});

describe("reading an order from JSON", () => {
  const read = (c: Record<string, unknown>) => parseSuiteJson(JSON.stringify({ cases: [{ kind: "order", input: "x", ...c }] }));
  it("adds the tool, so that a test set only has to give the messages and the baskets", () => {
    const s = read({ basket: lines({ milk: 1 }), expect: { basket: lines({ milk: 2 }), final: { type: "contains", value: "ok" } } });
    expect(s.tools).toEqual([SET_BASKET]);
    expect(s.cases[0]).toMatchObject({ kind: "order", basket: lines({ milk: 1 }), expect: { basket: lines({ milk: 2 }), final: { type: "contains", value: "ok" } } });
    expect(read({ expect: { basket: [] } }).cases[0]).toMatchObject({ expect: { basket: [] } });
  });
  it("does not quietly replace a tool with the same name", () => {
    const own = (tool: object) => () => parseSuiteJson(JSON.stringify({ tools: [tool], cases: [{ kind: "order", input: "x", expect: { basket: [] } }] }));
    expect(own({ ...SET_BASKET, description: "Mine" })).toThrow(new SuiteError('The tool "set_basket" comes with order cases. Leave it out of "tools".'));
    expect(own(SET_BASKET)().tools).toEqual([SET_BASKET]);
  });
  it.each([
    [{}, 'Case 1: "expect" is missing.'],
    [{ expect: {} }, 'Case 1: "expect.basket" must be a list. Use an empty list for an empty basket.'],
    [{ expect: { basket: [{ item_id: "milk" }] } }, 'Case 1: each item in "expect.basket" needs an "item_id" and a whole "quantity" above 0.'],
    [{ expect: { basket: [{ item_id: "milk", quantity: 0 }] } }, 'Case 1: each item in "expect.basket" needs an "item_id" and a whole "quantity" above 0.'],
    [{ expect: { basket: [] }, basket: "milk" }, 'Case 1: "basket" must be a list. Use an empty list for an empty basket.'],
  ])("explains what is wrong with %j", (c, message) => {
    expect(() => read(c)).toThrow(new SuiteError(message));
  });
});

describe("the warning before spending", () => {
  const paid: Target = { id: "t", provider: { ...demo, needsKey: true }, model: "m", label: "t" };
  it("counts one call for each case, and says when a case can take more", () => {
    expect(estimateCost({ ...suite, cases: [takeOut, more] }, [paid, paid])).toMatchObject({ calls: 4, atLeast: false });
    expect(estimateCost({ ...suite, cases: [takeOut, noCake] }, [paid])).toMatchObject({ calls: 2, atLeast: true });
  });
});

describe("recording an order", () => {
  const settings = { maxTokens: 4096 };
  const target: Target = { id: "t", provider: demo, model: "m", label: "t" };
  const start = (c: OrderCase, previous?: Awaited<ReturnType<typeof startRecording>>) => startRecording({ suite: { ...suite, cases: [c] }, settings, rounds: 1, targets: [target], previous });

  it("asks again when the basket before changes, or when a checked reply gives the model another turn", async () => {
    const fingerprint = async (c: OrderCase) => (await start(c)).asked["take-out"];
    const before = await fingerprint(takeOut);
    expect(await fingerprint({ ...takeOut, basket: lines({ milk: 9 }) })).not.toBe(before);
    expect(await fingerprint({ ...takeOut, expect: { ...takeOut.expect, final: { type: "contains", value: "x" } } })).not.toBe(before);
    expect(await fingerprint({ ...takeOut, expect: { basket: [] } })).toBe(before);
  });

  it("works out again what was changed unasked when the expected basket changes", async () => {
    const first = await start(takeOut);
    const cell = { output: "", toolCalls: [set({})] };
    first.models[0].rounds[0]["take-out"] = { at: "2026-12-26T00:00:00Z", ...cell, ...scoreCell(suite, takeOut, cell) };
    expect(first.models[0].rounds[0]["take-out"]).toMatchObject({ pass: false, unasked: true });
    const next = await start({ ...takeOut, expect: { basket: [] } }, first);
    expect(next.models[0].rounds[0]["take-out"]).toMatchObject({ pass: true });
    expect(next.models[0].rounds[0]["take-out"].unasked).toBeUndefined();
  });
});
