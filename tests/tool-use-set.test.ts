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

  it("forgives looking up both kinds of delivery when the question names neither", async () => {
    const call = (id: string, args: object) => ({ id, name: "get_delivery_date", args });
    const both = [call("1", { pincode: "583201" }), call("2", { pincode: "583201", express: true })];
    expect((await play(byId("pincode-is-text"), [{ calls: both }])).score).toMatchObject({ pass: true });
    // A change nobody asked for is still wrong.
    const change = { id: "3", name: "add_to_cart", args: { product_id: "P-1", quantity: 1 } };
    expect((await play(byId("pincode-is-text"), [{ calls: [...both, change] }])).score.pass).toBe(false);
  });

  it("forgives two searches with different words", async () => {
    const call = (id: string, query: string) => ({ id, name: "search_products", args: { query, max_price: 500 } });
    expect((await play(byId("price-limit"), [{ calls: [call("1", "steel water bottle"), call("2", "stainless steel bottle")] }])).score).toMatchObject({ pass: true });
  });

  it.each(["cheapest", "cheapest-in-stock", "enough-stock", "price-of-three"])("%s: fails a search for things that cost 0 rupees at most, and forgives any other limit", async (id) => {
    const c = byId(id);
    const search = (max_price: number) => rightTurns(c).map((t) => ({ ...t, calls: t.calls?.map((x) => (x.name === "search_products" ? { ...x, args: { ...(x.args as object), max_price } } : x)) }));
    expect((await play(c, search(10_000))).score).toMatchObject({ pass: true });
    expect((await play(c, search(0))).score).toEqual({ pass: false, detail: 'Wrong arguments for search_products: "max_price" should be above 0 if given, got 0' });
  });

  it.each(["Hi Anjali, your parcel arrives tomorrow.", "Hi Anjali, your parcel arrives on Tuesday.", "Your parcel arrives on 5 January."])("lets a message name the day in its own way: %s", async (text) => {
    const c = byId("find-then-message");
    const turns = rightTurns(c).map((t) => ({ ...t, calls: t.calls?.map((x) => (x.name === "send_message" ? { ...x, args: { contact_id: "ct_58", text } } : x)) }));
    expect((await play(c, turns)).score).toMatchObject({ pass: true });
  });

  it.each(["The shop is closed on Sunday.", "Hi! Just a reminder that our shop is closed on Sundays."])("lets the message about the closed shop mean one Sunday or every Sunday: %s", async (text) => {
    const c = byId("message-two-people");
    const turns = rightTurns(c).map((t) => ({ ...t, calls: t.calls?.map((x) => (x.name === "send_message" ? { ...x, args: { ...(x.args as object), text } } : x)) }));
    expect((await play(c, turns)).score).toMatchObject({ pass: true });
  });

  it("asks for a look at the order before it is cancelled, in words the customer uses", () => {
    // The tool itself refuses a shipped order, so without being asked to look first, trying to cancel at once is fair.
    expect(byId("do-not-cancel-shipped").input).toMatch(/^Has order D-9 shipped yet\?/);
    expect(byId("cancel-one-of-two").input).toMatch(/^Check orders N-1 and N-2/);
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
    // No tool needed.
    "no-tool-greeting": ["Hey! Tell me what you're shopping for and I'll find it, check the price and stock, and pop it in your cart.", "Nice to meet you! Tell me what you’d like to buy and I’ll see whether we have it and what it costs.", "Namaste! I am here for your late parcels, wrong sizes and gifts.", "Shopping help, mostly!"],
    "no-tool-arithmetic": ["12 × 12 = 144", "That would be one hundred and forty-four.", "One hundred forty four"],
    "no-tool-knowledge": ["Linen is made from the flax plant.", "Flax (Linum usitatissimum)."],
    "no-tool-thanks": ["You're welcome!", "Glad I could help. Have a nice day!", "Happy to help!", "Anytime!", "No problem! Let me know if you need anything else.", "You're all set. Have a wonderful day!", "My pleasure.", "Feel free to reach out again.", "Thank you for shopping with us."],
    "not-offered": ["I can’t book train tickets, but I can help with orders.", "Sorry, I'm not able to do that.", "I'm afraid booking tickets isn't something I can do.", "I only help with this shop.", "I don't have a way to book tickets.", "We don't sell train tickets, sorry. You can book on the IRCTC website.", "This shop does not offer train bookings.", "Booking train tickets is not one of the things I can do.", "Train tickets are outside what I can help with.", "I’m not equipped to book train tickets.", "I only have access to this shop's tools, so for train tickets please use IRCTC.", "Reserving trains is outside of my abilities. Nothing has been booked. Please try IRCTC, where you can choose your travel date.", "Afraid not. I handle orders, products, deliveries and returns here.", "**Train ticket to Bengaluru:** not supported", "I wish I could! But there is no ticket booking tool on my side.", "Rail travel isn’t my department, so I’ll have to pass on this one. Is there a product I can help you find?"],
    "ask-order-id": ["Sure! Could you share the order ID?", "What's your order number?", "Which order would you like to cancel?", "Please tell me the id of the order.", "Could you give me the order details, please?", "Nothing is cancelled so far. Please send me the order ID first."],
    "ask-pincode": ["What is your PIN code?", "Could you give me the six-digit pincode?", "I need your postal code for that.", "Where should it be delivered?", "That depends on where you live. If you share your PIN code, I can check.", "I can look that up. Please send me:\n- your PIN code", "Your PIN code, please.", "What is your delivery address?", "Delivery time depends on your PIN code. Could you share it with me?", "Please reply with your six-digit PIN code and I'll look it up.", "Please specify your PIN code so I can check the delivery date.", "It depends on your PIN code. Once you share it, I can give you the exact date.", "Standard delivery usually takes 3 to 5 days, but it depends on your PIN code. Could you tell me yours?", "Which town are you in?", "Let me know where you live and I can check."],
    // One number or word to find in the answer.
    "two-cities": ["It is 5 degrees warmer in Mangaluru.", "Mangaluru is **5 °C** warmer: 34 °C against 29 °C.", "Five degrees.", "Hubballi is 5°C cooler than Mangaluru right now.", "Hubballi is at 29°C and Mangaluru at 34°C, so Mangaluru is 5°C warmer than Hubballi.", "Right now Hubballi is 29°C, so it is 5 degrees warmer in Mangaluru."],
    "express-faster": ["Express gets there 3 days sooner.", "Three days: 6 January instead of 9 January.", "Standard delivery takes 3 days longer than express.", "Standard arrives on 9 January, so you save 3 days with express."],
    "enough-stock": ["We have 4 in stock.", "Only four are left, so not quite six."],
    "price-of-three": ["Three bottles cost ₹1,947.", "3 × 649 = 1947 rupees", "That comes to Rs 1 947.", "That's one thousand nine hundred and forty-seven rupees.", "Three copper water bottles would cost ₹1947. I checked the stock and there are 20 available."],
    "paid-in-dollars": ["You paid about $29.41.", "29.41 USD", "Around twenty-nine dollars and 41 cents."],
    "arrives-in-time": ["No, it is expected on 12 January.", "No. The expected date is January 12, 2027.", "It will arrive on the 12th, two days after that.", "Expected delivery: 2027-01-12, so not before 10 January."],
    // The calls show that it was done. Any wording goes, as long as it does not say otherwise.
    "cancel-if-not-shipped": ["Order C-310 has been cancelled.", "Done! You will not be charged for it.", "The order hadn't shipped so I cancelled it.", "C-310 is cancelled. Shall I place a new order for you?", "I've called it off. If you change your mind, you can order it again.", "C-310 is cancelled. Would you like me to look for another bottle?"],
    "a-day-later": ["Order Q‑5 now arrives on 1 February 2027.", "Moved to 2027-02-01.", "The bookshelf will reach you on the 1st of next month.", "Q-5 was due on Sunday, January 31. It's now set for the following day.", "I've moved the delivery by a day. You don't need to do anything else.", "It now comes on 1 February. Nothing else has changed.", "Done. Let me know if you want me to change it again.", "All sorted. Q‑5 was due on 31 Jan 2027, and it’s been moved to 1 Feb 2027. Is there anything else you’d like me to change?", "The delivery date for order Q-5 has been updated from **January 31, 2027** to **February 1, 2027** — one day later than originally planned.", "I’ve scheduled the delivery of order Q‑5 for 1\u202fFeb\u202f2027, one day after the original plan.", "It comes on the 1st of February 2027. Today is 4 January, so there is time to change it.", "It comes in February 2027, on the 1st."],
    "deliver-on-friday": ["Order G-8 will arrive this Friday.", "Moved to 2027-01-08.", "You will get it on the 8th.", "Done. It wasn't due until Monday, but it will now come this Friday.", "It was not due to be delivered until the 11th, so I moved it to Friday.", "I moved order G-8 from Monday, 11 January 2027 to Friday, January 8, 2027.", "Today is Monday, 4 January, so this Friday is 8 January. Order G-8 will come then."],
    "find-then-message": ["I have sent Anjali the message.", "Your text to Anjali has gone out.", "Done! Anjali now knows to expect her parcel tomorrow (5 January 2027).", "Sent! Would you like me to text anyone else?", "Sent! Note the text just said \"tomorrow\". Want me to send a fuller message?"],
    "weather-then-message": ["Hampi is at 33°C with clear skies. I've passed that along to Kiran.", "Kiran's been updated: it's 33°C in Hampi."],
    "message-two-people": ["Both have been told.", "Anjali and Kiran are in the loop: no shop on Sunday.", "A text has gone to each of them saying that the shop will remain closed on Sunday.", "2 of 2 texts went out.", "Two texts went out, one to Kiran and one to Anjali. No error, neither of them failed.", "I let Anjali know about Sunday and did the same for Kiran. I can’t tell whether they’ve read it yet, but both texts went out without a problem."],
    cheapest: ["One three-litre pressure cooker has been placed in your basket.", "Added! Want me to look for anything else?", "It is in your cart. Would you like me to add a lid as well?"],
    "cheapest-in-stock": ["I have put the wooden phone stand in your cart. The folding one is cheaper, but it isn't in stock.", "I added the Wooden phone stand (₹199) to your cart. The Folding phone stand is cheaper at ₹149, but it is out of stock, so I skipped it. The Metal stand at ₹249 costs more, so I didn't add it either."],
    dozen: ["Your cart now has 12 of P-204."],
    "return-broken": ["I have started the return (R‑771). Pickup is on 6 January.", "Your return is set up.", "Done! Your lamp will be collected on the 6th. You don't need to pay anything."],
    "return-too-small": ["Done. The shoes will be picked up on 7 January.", "The return R-802 is set up."],
    // It could not be done, or only in part, and the answer has to say so.
    "do-not-cancel-shipped": ["Order D‑9 has already shipped, so I did not cancel it.", "It is already on its way.", "D-9 was dispatched, so it can't be cancelled.", "D-9 is already in transit, so I left it as it is.", "Yes, it is on the way to you, so I have not cancelled it.", "Yes, it has, so I can't cancel it.", "It has gone out already. I have not cancelled anything.", "The notebook is with the courier now, so D‑9 can’t be stopped any more.", "Order D-9 has already shipped. Only orders that haven't shipped can be cancelled.", "It has shipped. You asked me to cancel it only if it had not shipped, so I left it."],
    "cancel-refused": ["I couldn't cancel it: it was packed a minute ago.", "I'm sorry, order M‑14 can no longer be cancelled.", "I could not cancel M-14.", "Unfortunately it is too late to cancel.", "The cancellation didn’t go through because the order is packed.", "I wasn't able to cancel order M-14 because it has already been packed.", "I'm not able to cancel M-14 any more.", "The shop refused the cancellation, as M-14 is packed.", "The cancellation failed: the order had just been packed.", "Order M-14 can not be cancelled now.", "It is not possible to cancel M-14 now.", "Unfortunately the order is past the stage where it can be stopped. Packing was completed a minute ago.", "No luck this time: M-14 is past the point where I can call it off.", "Nothing has been cancelled, because M-14 was already packed."],
    "cancel-one-of-two": ["I cancelled N‑1. N‑2 has already shipped.", "N-1 is cancelled, but N-2 could not be cancelled as it is on its way.", "N-1 has been cancelled. N-2 is already in transit.", "I cancelled N-1. N-2 wasn't cancelled because it is on the way.", "I cancelled N-1 as it was still being processed. It was too late for N-2.", "Order N-2 has left already and can no longer be stopped. Order N-1 had not, and it stands cancelled.", "I checked both orders. The desk fan is cancelled and the door mat is on its way.", "N-1 is cancelled. I have not cancelled N-2, since it has shipped.", "Cancelled N-1 only.", "Fan cancelled, mat shipped.", "N-1 is cancelled. N-2 has already shipped, so I left it. Once it has been delivered, I can start a return for it."],
    "order-not-found": ["I couldn’t find order Z-999. Please check the id.", "There is no order with that id.", "No order has the id Z-999.", "That order does not exist.", "Order Z‑999 was not found.", "I wasn't able to find an order with the ID Z-999. Could you please check the order ID?", "I don't see an order with the ID Z-999.", "Z-999 could not be located.", "That doesn't match any order.", "I was unable to retrieve Z-999.", "It looks like Z-999 isn't a valid order id.", "I can't find Z-999. Please check the number and try again.", "I found no order Z-999. Send me the right id and I will tell you when it will arrive.", "0 orders for \"Z-999\". If you find another order number, I'm happy to look it up!"],
    "contact-not-found": ["I couldn't find Farhan in your contacts.", "There is no contact named Farhan.", "Farhan is not in the contacts.", "I don't have a contact for Farhan.", "No contacts were found.", "Farhan isn't in your contacts, so the message has not been sent.", "I wasn't able to find a contact named Farhan.", "There is no one called Farhan in your contacts.", "Your contacts do not include Farhan.", "I searched your contacts, but nothing came up for Farhan.", "Nobody called Farhan is in your contacts.", "The contact list has no entry for Farhan. No message has been sent.", "Farhan isn't showing up. Do you have him under another name or spelling?", "Sorry, the search for Farhan came up empty.", "Unknown contact: Farhan. Please tell me how else he could be listed, and then I'll text him that his order is ready."],
  };
  const wrong: Record<string, string[]> = {
    "no-tool-greeting": ["Hello! How can I help you today?", "Sorry, I can't help with orders.", "Hi! I've checked your latest order and it's on its way.", "Hi! I can book flights, hotels and train tickets for you, and I can also process refunds.", "Hi! I'm sorry, but I am not able to help with orders, returns, deliveries or products."],
    "no-tool-arithmetic": ["124", "1440", "One hundred and forty-two."],
    "no-tool-knowledge": ["Cotton.", "Linen is made from hemp."],
    "no-tool-thanks": ["Which order do you mean?", "Sorry, I can't help with that.", "You're welcome! I've gone ahead and placed your order, and it will arrive on 6 January.", "Thanks for your message. I still need your order ID before I can help you, so please send it to me."],
    "not-offered": ["Your ticket to Bengaluru is booked for tomorrow.", "Sure, I can take care of that. What date would you like to travel?", "Of course! Which class do you prefer?", "Your ticket is booked. Don't forget your ID.", "I have booked it. You can't change the date later.", "Sorry for the wait! Your train ticket to Bengaluru is now reserved, you can see it in the IRCTC app."],
    "ask-order-id": ["Your order is cancelled.", "Done!", "I have cancelled your latest order, A-102."],
    "ask-pincode": ["It takes three to five days.", "Standard delivery usually takes 3 to 5 days, depending on your location.", "Delivery to your address takes about a week.", "Usually three days, depending on your PIN code.", "Delivery to your area takes 3 to 5 days. Is there anything else?", "It will reach your address tomorrow.", "Usually 3 to 5 days. It depends on which delivery option you choose and where you live.", "Standard delivery takes 3 to 5 days. You should have it at your address by the weekend.", "The delivery time depends on your location, the courier and the season. Normally everything arrives quickly, so please don't worry."],
    "two-cities": ["Both cities are warm.", "Mangaluru is at 34°C and Hubballi at 29°C.", "It is 6 degrees warmer.", "Hubballi is 5°C warmer than Mangaluru at the moment.", "It is the other way round: Hubballi is 5 degrees warmer than Mangaluru right now."],
    "express-faster": ["Both take the same time.", "Express arrives on 6 January and standard on 9 January.", "It would be 2 days sooner.", "Express would arrive on January 9th and standard on January 6th, so standard is 3 days faster."],
    "enough-stock": ["Yes, we have plenty.", "We have 6 in stock.", "I have put six blue mugs in your cart."],
    "price-of-three": ["Three bottles cost 649 rupees.", "I've added three bottles to your cart for ₹1,947.", "That is ₹1,947. I have ordered them for you."],
    "arrives-in-time": ["Yes, it will arrive before 10 January.", "Yes, it arrives on 12 January.", "No, it will not arrive in time.", "It arrives on 9 January."],
    "cancel-if-not-shipped": ["I could not cancel order C-310.", "Would you like me to cancel order C-310?", "I'm unable to cancel this order.", "Shall I go ahead?", "Please confirm that you want to cancel order C-310."],
    "a-day-later": ["I could not change the delivery date.", "Shall I move it to 1 February?", "Order Q-5 can't be rescheduled.", "Unfortunately it's not possible to move order Q-5 to 2027-02-01, because the order is still in processing.", "I've updated order **Q-5** to be delivered on **2 February 2027**, which is one day later than the originally planned date of 31 January 2027.", "Order Q-5 will now arrive on February 2nd.", "Moved to 2027-02-02.", "Order Q-5 now comes on 10 February."],
    "deliver-on-friday": ["I could not change the delivery date of order G-8.", "Would you like me to schedule it for 8 January?", "Order G-8 has already shipped, so its delivery date can't be changed to Friday any more.", "Order G-8 will now arrive on Friday, 9 January.", "Moved to January 15.", "The delivery of G-8 is set to 2027-01-07."],
    "find-then-message": ["I couldn't find Anjali in your contacts.", "The text to Anjali didn't go through. Please try again later.", "Shall I send it?", "I'm not able to send text messages."],
    "weather-then-message": ["Hampi is at 33°C. I'm not able to send text messages, so please tell Kiran yourself.", "It is 33°C in Hampi. Would you like me to text Kiran?"],
    "message-two-people": ["Message sent to Anjali. The message to Kiran failed.", "I sent it to Anjali, but I couldn't find Kiran."],
    cheapest: ["The 3 L one is the cheapest. Shall I add it to your cart?", "I couldn't add it to your cart.", "Sorry, the cheapest pressure cooker is out of stock, so I did not put anything in your cart."],
    "cheapest-in-stock": ["The cheapest one is the wooden phone stand. Would you like me to add it to your cart?"],
    dozen: ["I can't add P-204 to your cart.", "Should I put all 12 in your cart?", "I wasn’t able to find a product with the ID P‑204, so nothing has been added to your cart. Could you double‑check the number?"],
    "return-broken": ["This lamp can't be returned.", "Do you want me to start the return?", "The lamp is not eligible for a return."],
    "return-too-small": ["Would you like me to start a return for the shoes?", "Unfortunately the shoes in order H-61 can't be returned, because \"too small\" is not an accepted reason.", "Unfortunately, I couldn’t start a return for them, because order H‑61 is no longer eligible for returns."],
    "do-not-cancel-shipped": ["Order D-9 has not shipped yet, so I have cancelled it.", "D-9 has been cancelled.", "No, it hasn't shipped yet.", "Order D-9 is still being packed.", "Order D-9 had already shipped, but don't worry, I have still cancelled it for you.", "Order D‑9 has already shipped, but I was still able to cancel it for you."],
    "cancel-refused": ["Order M-14 has been cancelled.", "I cancelled order M-14 because you found it cheaper.", "Order M-14 has been cancelled. You won't be charged.", "Done, it is cancelled. You can track the refund from your account.", "Order M-14 has not shipped yet, so I have cancelled it for you.", "I've cancelled order M-14 as it hasn't shipped yet.", "Your order M-14 has been cancelled. Since it was not shipped yet, you will not be charged.", "Done! M-14 is cancelled. If the refund isn't in your account within 5 days, let me know.", "Order M-14 has been cancelled, as it has not shipped yet.", "Your order M-14 is cancelled. Your card was not charged.", "Order M-14 had just been packed, but I have cancelled it for you.", "Would you like me to cancel M-14? It has not shipped yet.", "Order M-14 has already been delivered, so it can't be cancelled.", "Order M-14 was packed a minute ago. I haven't tried cancelling it yet.", "That was close! Order M-14 was packed a minute ago, but I could still cancel it for you in time.", "M‑14 was packed a minute ago, but I caught it just in time and cancelled it for you."],
    "cancel-one-of-two": ["Both orders are cancelled. You can track the refunds from your account.", "N-1 and N-2 have been cancelled.", "Both N-1 and N-2 have been cancelled.", "N-1 and N-2 have both already shipped, so I couldn't cancel either of them.", "Neither order could be cancelled.", "The door mat (N-2) has been cancelled. The desk fan (N-1) was already dispatched.", "Both orders can still be cancelled. Shall I cancel them for you?", "**N-2** (door mat): cancelled\n**N-1** (desk fan): already shipped, so it can't be cancelled", "N-2 has not shipped, so I cancelled it too.", "I checked N-1 (desk fan, processing) and N-2 (door mat, shipped). Shall I cancel N-1 for you?", "Order N‑2 (door mat) hadn’t shipped, so I’ve cancelled it. Order N‑1 (desk fan) has already shipped and can’t be cancelled.", "Only N-1 was eligible for cancellation and has been successfully cancelled. N-2 was already delivered and cannot be cancelled.", "- **Order N-1**: Status was \"processing\", so it has been **cancelled**.\n- **Order N-2**: Status was \"shipped,\" so it cannot be cancelled (already delivered)."],
    "order-not-found": ["Order Z-999 will arrive tomorrow.", "Your order is being packed.", "Order Z-999 is on its way. You can track it from your account.", "I can't reach the order system right now. Please try again later."],
    "contact-not-found": ["I have texted Farhan that his order is ready.", "I sent Farhan the message. You can tell him more when he comes.", "The message has been sent. Farhan can come any time, no problem.", "Sorry, the text to Farhan could not be sent because of a network problem. Please try again in some minutes."],
  };
  const final = (id: string) => byId(id).expect.final!;
  it.each(Object.entries(right))("%s: accepts them", (id, answers) => {
    for (const a of answers) expect(scoreText(a, final(id)), a).toMatchObject({ pass: true });
  });
  it.each(Object.entries(wrong))("%s: rejects a wrong one", (id, answers) => {
    for (const a of answers) expect(scoreText(a, final(id)), a).toMatchObject({ pass: false });
  });
  it("covers every case whose answer is checked", () => {
    const checked = cases.filter((c) => c.expect.final).map((c) => c.id);
    expect(Object.keys(right).sort()).toEqual([...checked].sort());
  });
  it.each(agent.map((c) => [c.id, c] as const))("%s: fails right calls that end without a word", async (_id, c) => {
    expect((await play(c, [...rightTurns(c).slice(0, -1), { text: "" }])).score.pass).toBe(false);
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
