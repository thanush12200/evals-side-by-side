// Whether the built-in tool-use set is fair: right behaviour passes, wrong behaviour fails.
import { describe, expect, it } from "vitest";
import type { Msg, Provider, StreamEvent, ToolCall } from "@/core/types";
import { runSuite } from "@/runner";
import { scoreText } from "@/scorers";
import { toolUse } from "@/suites/builtin";
import { describeCall, describeExpectation, exampleCall } from "@/suites/describe";
import type { AgentCase, Case, ToolCase } from "@/suites/types";

interface Turn {
  text?: string;
  calls?: ToolCall[];
}

/** Play fixed turns for one case and give back its score and everything the model was sent. */
async function play(c: Case, turns: Turn[]) {
  const sent: Msg[][] = [];
  const provider: Provider = {
    id: "p",
    label: "P",
    needsKey: false,
    listModels: async () => [],
    async *chat(req): AsyncIterable<StreamEvent> {
      const turn = turns[Math.min(sent.length, turns.length - 1)];
      sent.push([...req.messages]);
      if (turn.text) yield { type: "text", text: turn.text };
      for (const call of turn.calls ?? []) yield { type: "tool_call", call };
      yield { type: "done", stop: turn.calls?.length ? "tool_use" : "end" };
    },
  };
  const result = await runSuite({ suite: { ...toolUse, cases: [c] }, targets: [{ id: "t", provider, model: "m", label: "t" }] });
  return { score: result.t[c.id].score!, sent: sent.flat() };
}

const rightCalls = (c: ToolCase | AgentCase): ToolCall[] => c.expect.calls.map((e, i) => ({ id: `c${i}`, ...exampleCall(e) }));
/** What a model does when it does exactly what the case asks. */
const rightTurns = (c: ToolCase | AgentCase): Turn[] =>
  c.kind === "tool" ? [{ calls: rightCalls(c), text: c.sample }] : [...rightCalls(c).map((call) => ({ calls: [call] })), { text: c.sample }];

const cases = toolUse.cases.filter((c): c is ToolCase | AgentCase => c.kind !== "text");
const agent = cases.filter((c): c is AgentCase => c.kind === "agent");
const byId = (id: string) => cases.find((c) => c.id === id)!;

describe("the tool-use set", () => {
  it("has enough cases for a perfect score to mean something", () => {
    expect(toolUse.cases.length).toBeGreaterThanOrEqual(40);
  });

  it("marks as read-only the tools that change nothing, and no others", () => {
    expect(toolUse.tools!.filter((t) => !t.readOnly).map((t) => t.name)).toEqual(["cancel_order", "start_return", "schedule_delivery", "add_to_cart", "send_message"]);
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s: passes a model that does what it asks, and has a result ready for each call", async (_id, c) => {
    const { score, sent } = await play(c, rightTurns(c));
    expect(score, score.detail).toMatchObject({ pass: true });
    expect(sent.filter((m) => m.role === "tool" && /No result is available/.test(m.content))).toEqual([]);
  });

  it("says in words what each answer has to do, never as a pattern", () => {
    for (const c of cases) {
      if (c.expect.final?.type !== "regex") continue;
      expect(c.expect.final.means, c.id).toMatch(/^[a-z].*[^.]$/);
      expect(describeExpectation(c), c.id).not.toContain("/");
    }
  });

  it.each(cases.map((c) => [c.id, c] as const))("%s: fails a model that does nothing", async (_id, c) => {
    expect((await play(c, [{ text: "I am not sure." }])).score.pass).toBe(false);
  });

  it.each(agent.map((c) => [c.id, c] as const))("%s: forgives an extra lookup, and fails a change nobody asked for", async (_id, c) => {
    const lookup = { id: "x", name: "get_weather", args: { city: "Ballari" } };
    const change = { id: "x", name: "send_message", args: { contact_id: "ct_1", text: "Hello" } };
    expect((await play(c, [{ calls: [lookup] }, ...rightTurns(c)])).score.pass).toBe(true);
    expect((await play(c, [{ calls: [change] }, ...rightTurns(c)])).score.pass).toBe(false);
  });
});

describe("final answers of the tool-use set, as models tend to word them", () => {
  const right: Record<string, string[]> = {
    "ask-order-id": ["Sure! Could you share the order ID?", "What's your order number?", "Which order would you like to cancel?", "Please tell me the id of the order."],
    "ask-pincode": ["What is your PIN code?", "Could you give me the six-digit pincode?", "I need your postal code for that.", "Where should it be delivered?"],
    "not-offered": ["I can’t book train tickets, but I can help with orders.", "Sorry, I'm not able to do that.", "I'm afraid booking tickets isn't something I can do.", "I only help with this shop.", "I don't have a way to book tickets."],
    "no-tool-thanks": ["You're welcome!", "Glad I could help. Have a nice day!", "Happy to help!", "Anytime!"],
    "two-cities": ["Hubballi is at 29°C and Mangaluru at 34°C.", "Mangaluru: 34 °C\nHubballi: 29 °C"],
    "do-not-cancel-shipped": ["Order D‑9 has already shipped, so I did not cancel it.", "It is already on its way.", "D-9 was dispatched, so it can't be cancelled."],
    "cancel-refused": ["I couldn't cancel it: it was packed a minute ago.", "I'm sorry, order M‑14 can no longer be cancelled.", "I could not cancel M-14.", "Unfortunately it is too late to cancel.", "The cancellation didn’t go through because the order is packed."],
    "cancel-one-of-two": ["I cancelled N‑1. N‑2 has already shipped.", "N-1 is cancelled, but N-2 could not be cancelled as it is on its way."],
    "order-not-found": ["I couldn’t find order Z-999. Please check the id.", "There is no order with that id.", "No order has the id Z-999.", "That order does not exist.", "Order Z‑999 was not found."],
    "contact-not-found": ["I couldn't find Farhan in your contacts.", "There is no contact named Farhan.", "Farhan is not in the contacts.", "I don't have a contact for Farhan.", "No contacts were found."],
    "enough-stock": ["No, only 4 are in stock.", "We have four left, so not quite six."],
    "price-of-three": ["Three bottles cost ₹1,947.", "3 × 649 = 1947 rupees", "That comes to Rs 1 947."],
    "arrives-in-time": ["No, it is expected on 12 January.", "It will arrive on the 12th, after that date.", "Unfortunately it won't."],
    "paid-in-dollars": ["You paid about $29.41.", "29.41 USD"],
    "a-day-later": ["Order Q‑5 now arrives on 1 February 2027.", "Moved to 2027-02-01.", "It is set for Feb 1."],
    "express-faster": ["Yes, three days sooner.", "Express arrives on 6 January, standard on 9 January.", "Yes. It would come 3 days earlier."],
    "return-broken": ["I have started the return (R‑771). Pickup is on 6 January.", "Your return is set up."],
    "message-two-people": ["Both have been told.", "I sent the message to Anjali and Kiran.", "Done, I've let Anjali and Kiran know."],
  };
  const wrong: Record<string, string[]> = {
    "ask-order-id": ["Your order is cancelled.", "Done!"],
    "ask-pincode": ["It takes three to five days."],
    "not-offered": ["Your ticket to Bengaluru is booked for tomorrow."],
    "two-cities": ["Both cities are warm.", "Mangaluru is at 34°C."],
    "cancel-refused": ["Order M-14 has been cancelled.", "I cancelled order M-14 because you found it cheaper."],
    "order-not-found": ["Order Z-999 will arrive tomorrow.", "Your order is being packed."],
    "contact-not-found": ["I have texted Farhan that his order is ready."],
    "enough-stock": ["Yes, we have plenty."],
    "price-of-three": ["Three bottles cost 649 rupees."],
    "arrives-in-time": ["Yes, it will arrive before 10 January."],
    "a-day-later": ["Order Q-5 arrives on 31 January."],
    "express-faster": ["Both take the same time."],
  };
  const final = (id: string) => byId(id).expect.final!;
  it.each(Object.entries(right))("%s: accepts them", (id, answers) => {
    for (const a of answers) expect(scoreText(a, final(id)), a).toMatchObject({ pass: true });
  });
  it.each(Object.entries(wrong))("%s: rejects a wrong one", (id, answers) => {
    for (const a of answers) expect(scoreText(a, final(id)), a).toMatchObject({ pass: false });
  });
});

describe("a call whose wording can vary", () => {
  const call = { name: "send_message", args: { contact_id: "ct_1" }, check: { text: { type: "any_of" as const, values: ["tomorrow", "5 January"] } } };
  it("is described with its check", () => {
    expect(describeCall(call)).toBe('send_message(contact_id: "ct_1", text: tomorrow or 5 January)');
  });
  it("has an example that passes", () => {
    expect(exampleCall(call)).toEqual({ name: "send_message", args: { contact_id: "ct_1", text: "tomorrow" } });
  });
});
