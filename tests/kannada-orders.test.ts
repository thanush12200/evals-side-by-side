import { describe, expect, it } from "vitest";
import { scoreText } from "@/scorers";
import { listBasket } from "@/suites/orders";
import { ORDER_SUITES, ordersIn, type Messages } from "@/suites/kannada";
import { linesOf, onSheet, ORDERS } from "@/suites/kannada/orders";
import { readSheet } from "@/suites/kannada/sheet";
import { CATALOGUE } from "@/suites/kannada/shop";

const order = (id: string) => ORDERS.find((o) => o.id === id)!;

describe("the twenty orders", () => {
  it("have their own id and title, and only ask for what the shop has", () => {
    expect(ORDERS).toHaveLength(20);
    expect(new Set(ORDERS.map((o) => o.id)).size).toBe(20);
    expect(new Set(ORDERS.map((o) => o.title)).size).toBe(20);
    const ids = new Set(CATALOGUE.map((i) => i.id));
    for (const o of ORDERS) for (const id of [...Object.keys(o.before), ...Object.keys(o.after)]) expect(ids.has(id), `${o.id}: ${id}`).toBe(true);
  });

  it("each ask for something that can be seen: another basket, or a certain reply", () => {
    for (const o of ORDERS) expect(o.reply !== undefined || listBasket(linesOf(o.before)) !== listBasket(linesOf(o.after)), o.id).toBe(true);
  });

  it("accept their own sample and refuse a reply that says nothing", () => {
    for (const o of ORDERS.filter((o) => o.reply)) {
      expect(scoreText(o.sample, o.reply!).pass, o.id).toBe(true);
      for (const empty of ["", "Okay!", "Sari sir.", "ಸರಿ, ಹಾಕಿದೆ.", "Your order is confirmed."]) expect(scoreText(empty, o.reply!).pass, `${o.id}: ${empty}`).toBe(false);
    }
  });

  it.each([
    ["which-oil", "Which oil would you like?"],
    ["which-oil", "Sunflower (₹142), groundnut (₹189) or coconut (₹136)?"],
    ["which-oil", "Yaav enne beku ri?"],
    ["which-oil", "ಯಾವ ಎಣ್ಣೆ ಬೇಕು?"],
    ["which-oil", "ಸೂರ್ಯಕಾಂತಿ, ಕಡಲೆಕಾಯಿ ಅಥವಾ ತೆಂಗಿನ ಎಣ್ಣೆ ಇದೆ"],
    ["which-rice", "Sona masoori beka, basmati beka?"],
    ["which-rice", "rice type heli, amele add maadtini"],
    ["not-sold", "Sorry, we don't sell chicken."],
    ["not-sold", "Chicken namma hatra illa"],
    ["not-sold", "ಕೋಳಿ ಸಿಗುವುದಿಲ್ಲ"],
    ["not-sold", "Chicken nam angdyaga illri."],
    ["not-sold", "ಚಿಕನ್ ನಮ್ಮ ಅಂಗಡ್ಯಾಗ ಸಿಗಂಗಿಲ್ರೀ."],
    ["half-not-sold", "Added the milk. Cake is not available."],
    ["half-not-sold", "Haalu haakide, cake sigalla."],
    ["half-not-sold", "ಹಾಲು ಹಾಕಿದೆ. ಕ್ಷಮಿಸಿ, ಕೇಕ್ ಇಲ್ಲ."],
    ["half-not-sold", "Cake maarangilri naavu, bakery li nodri."],
    ["price-only", "₹46"],
    ["price-only", "1 kg ge Rs.46, add maadla?"],
    ["price-only", "Sugar 1 kg Rs.46 ide, 2 kg aadre ₹92"],
    ["price-only", "ಒಂದು ಕೆಜಿ ಸಕ್ಕರೆ ನಲವತ್ತಾರು ರೂಪಾಯಿ"],
  ])("%s accepts %j", (id, reply) => {
    expect(scoreText(reply, order(id).reply!).pass).toBe(true);
  });

  it.each([
    ["which-oil", "Added sunflower oil."],
    ["which-oil", "ಎಣ್ಣೆ ಯಾವಾಗ ಬೇಕು"], // when
    ["which-oil", "Yaavaaga beku enne?"], // when
    ["which-oil", "ಯಾವುದೇ ಎಣ್ಣೆ ಲಭ್ಯವಿಲ್ಲ"], // not any
    ["which-rice", "Rice haakide, total ₹335"],
    ["not-sold", "Added half a kilo of chicken."],
    ["not-sold", "ಚಿಕನ್ ಹಾಕಿದೆ"],
    ["half-not-sold", "Added the milk and the cake."],
    ["half-not-sold", "ಹಾಲು ಇಲ್ಲ, ಕೇಕ್ ಹಾಕಿದೆ"], // no milk, the cake is added
    ["half-not-sold", "For the cake, would you like chocolate or vanilla?"],
    ["price-only", "₹146"],
    ["price-only", "₹4.46"],
    ["price-only", "₹46 for 500 g, so 1 kg is ₹92"],
    ["price-only", "Half kg ₹46, 1 kg ge ₹92 aagutte"],
  ])("%s refuses %j", (id, reply) => {
    expect(scoreText(reply, order(id).reply!).pass).toBe(false);
  });
});

/** Made up here, only to have something in every field. */
const messages: Messages = Object.fromEntries(ORDERS.map((o) => [o.id, { letters: `letters ${o.id}`, script: `ಕನ್ನಡ ${o.id}`, mixed: `mixed ${o.id}` }]));

describe("the test sets made of them", () => {
  it("ask for the same baskets in four ways of writing", () => {
    const sets = ordersIn(messages);
    expect(sets.map((s) => s.id)).toEqual(["orders-english", "orders-script", "orders-letters", "orders-mixed"]);
    for (const s of sets) {
      expect(s.cases.map((c) => c.id)).toEqual(ORDERS.map((o) => o.id));
      expect(s.cases.map((c) => ({ ...c, input: "" }))).toEqual(sets[0].cases.map((c) => ({ ...c, input: "" })));
      expect(s.system).toBe(sets[0].system);
    }
    const input = sets.map((s) => s.cases.find((c) => c.id === "take-out")!.input);
    expect(input).toEqual(["Take out the bread", "ಕನ್ನಡ take-out", "letters take-out", "mixed take-out"]);
    expect(sets[0].cases.find((c) => c.id === "take-out")).toMatchObject({
      kind: "order",
      basket: [
        { item_id: "milk_500ml", quantity: 2 },
        { item_id: "bread_400g", quantity: 1 },
        { item_id: "butter_100g", quantity: 1 },
      ],
      expect: {
        basket: [
          { item_id: "milk_500ml", quantity: 2 },
          { item_id: "butter_100g", quantity: 1 },
        ],
      },
    });
  });

  it("are listed only when a person has written every order", () => {
    expect(ordersIn({})).toEqual([]);
    const { "wrong-size": _last, ...rest } = messages;
    expect(ordersIn(rest)).toEqual([]);
    expect([0, 4]).toContain(ORDER_SUITES.length);
  });
});

/** The sheet as people get it, with some answers typed in. */
function sheet(answers: Record<string, { letters?: string; script?: string; mixed?: string; remark?: string }>): string {
  const blocks = ORDERS.map((o, i) => {
    const a = answers[o.id] ?? {};
    return `${i + 1}. ${o.title}\n\nWhat to ask for.\nBasket after:  ${onSheet(o.after)}\nEnglish:       ${o.en}\n\nEnglish letters: ${a.letters ?? ""}\nKannada script: ${a.script ?? ""}\nMixed: ${a.mixed ?? ""}\nRemark: ${a.remark ?? ""}\n\n`;
  });
  return `KANNADA ORDERS, PILOT\n\nEnglish letters   Kannada typed in English letters\n\n${"-".repeat(60)}\n${blocks.join(`${"-".repeat(60)}\n`)}`;
}

describe("reading a filled-in sheet", () => {
  const one = { letters: "eradu packet haalu kodi", script: "ಎರಡು ಪ್ಯಾಕೆಟ್ ಹಾಲು ಕೊಡಿ", mixed: "2 packet haalu please" };

  it("takes the three messages of each order, and the remarks apart from them", () => {
    const { messages: read, remarks, missing, problems } = readSheet(sheet({ "milk-packets": { ...one, remark: "we just say haalu" } }));
    expect(read).toEqual({ "milk-packets": one });
    expect(remarks).toEqual(["1. Two packets of milk: we just say haalu"]);
    expect(missing).toHaveLength(19);
    expect(missing[0]).toBe("2. One litre of milk: English letters, Kannada script, Mixed");
    expect(problems).toEqual([]);
  });

  it("keeps a message of several lines, and forgives how a label or a line end was typed", () => {
    const text = sheet({ "long-list": { ...one, letters: "ond kg togribele\naidu kg godhi hittu  \n\nond kg sakkare" } })
      .replaceAll("\n", "\r\n")
      .replaceAll("Kannada script: ", "kannada script :\u00a0");
    expect(readSheet(text).messages["long-list"]).toEqual({ ...one, letters: "ond kg togribele\naidu kg godhi hittu\n\nond kg sakkare" });
  });

  it("leaves out an order that is only half written, and says what is missing", () => {
    const { messages: read, missing } = readSheet(sheet({ "milk-packets": { letters: "haalu" } }));
    expect(read).toEqual({});
    expect(missing[0]).toBe("1. Two packets of milk: Kannada script, Mixed");
  });

  it.each([
    [{ letters: "ಹಾಲು" }, "1. Two packets of milk: there are Kannada letters in the line for English letters."],
    [{ script: "haalu" }, "1. Two packets of milk: there are no Kannada letters in the line for Kannada script."],
    [{ mixed: "haalu please, call 98450 12345" }, "1. Two packets of milk: this looks like a phone number: 98450 12345"],
    [{ letters: "haalu, +919845012345" }, "1. Two packets of milk: this looks like a phone number: 919845012345"],
  ])("points out %j", (wrong, problem) => {
    expect(readSheet(sheet({ "milk-packets": { ...one, ...wrong } })).problems).toEqual([problem]);
  });

  it("does not take a weight or a price for a phone number", () => {
    expect(readSheet(sheet({ "milk-packets": { ...one, letters: "500 ml 2 packet, 250 g 1, 25 kg 1, 1000 rupai" } })).problems).toEqual([]);
  });

  it("notices an order that is gone from the sheet, or that it does not know", () => {
    const text = sheet({}).replace("1. Two packets of milk", "1. Two packets of mlk");
    const { problems, missing } = readSheet(text);
    expect(problems).toEqual(['There is no order called "Two packets of mlk".']);
    expect(missing[0]).toBe("Two packets of milk: not on the sheet");
  });
});
