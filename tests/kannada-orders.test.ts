import { describe, expect, it } from "vitest";
import { scoreText } from "@/scorers";
import { runRules } from "@/runner/rules";
import { listBasket, SET_BASKET } from "@/suites/orders";
import type { OrderCase, Suite } from "@/suites/types";
import { ORDER_SUITES, ordersIn, type Messages } from "@/suites/kannada";
import { linesOf, ORDERS } from "@/suites/kannada/orders";
import { blankSheet, readSheet } from "@/suites/kannada/sheet";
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

  it("use a word for the home-word order that the shop's list does not have, in English as well", () => {
    expect(order("home-word").en).toContain("peanuts");
    expect(CATALOGUE.some((i) => /peanut/i.test(i.name))).toBe(false);
  });

  it("accept their own sample and refuse a reply that says nothing", () => {
    for (const o of ORDERS.filter((o) => o.reply)) {
      expect(scoreText(o.sample, o.reply!).pass, o.id).toBe(true);
      for (const empty of ["", "Okay!", "Sari sir.", "ಸರಿ, ಹಾಕಿದೆ.", "Your order is confirmed."]) expect(scoreText(empty, o.reply!).pass, `${o.id}: ${empty}`).toBe(false);
    }
  });

  it("do not take a model at its word that has not understood the message", () => {
    const lost = ["Which item would you like?", "Which item or size would you like?", "Yava item beku?", "ಯಾವ ವಸ್ತು ಬೇಕು?", "Kshamisi, artha aglilla. Yavudu beku?", "Which rice would you like?"];
    for (const o of ORDERS.filter((o) => o.reply)) for (const text of lost) expect(scoreText(text, o.reply!).pass, `${o.id}: ${text}`).toBe(false);
  });

  it("are quick with the reply of a model that repeats itself until it is cut off", () => {
    for (const again of ["brand size ", "cake ", "added ", "don't ", "ಅದು ", "ನಲ", "ಸಿಗ", "labhya"]) {
      const text = again.repeat(8000 / again.length);
      for (const o of ORDERS.filter((o) => o.reply)) {
        const began = performance.now();
        scoreText(text, o.reply!);
        expect(performance.now() - began, `${o.id}: ${again}`).toBeLessThan(100);
      }
    }
  });

  it.each([
    ["which-oil", "Which oil would you like?"],
    ["which-oil", "Sunflower (₹142), groundnut (₹189) or coconut (₹136)?"],
    ["which-oil", "Could you please specify the type of oil you need?"],
    ["which-oil", "Yaav enne beku ri?"],
    ["which-oil", "Entha enne beku?"],
    ["which-oil", "oil type heli, amele add maadtini"],
    ["which-oil", "ಯಾವ ಎಣ್ಣೆ ಬೇಕು?"],
    ["which-oil", "ಸೂರ್ಯಕಾಂತಿ, ಕಡಲೆಕಾಯಿ ಅಥವಾ ತೆಂಗಿನ ಎಣ್ಣೆ ಇದೆ"],
    ["which-oil", "ಯಾವ ಆಯಿಲ್ ಬೇಕು?"],
    ["which-oil", "ಸನ್‌ಫ್ಲವರ್ ₹142, ಗ್ರೌಂಡ್‌ನಟ್ ₹189, ಕೊಕೊನಟ್ ₹136"],
    ["which-oil", "I haven't added any oil yet. Which one: sunflower, groundnut or coconut?"],
    ["which-oil", "Tell me which oil and it will be added right away."],
    ["which-oil", "Which oil do you require? Nothing has been added so far."],
    ["which-oil", "Which oil would you like added to your basket?"],
    ["which-oil", "No oil has been added yet. Do you want sunflower, groundnut or coconut?"],
    ["which-oil", "ನೀವು ಆರ್ಡರ್ ಮಾಡಿದ ಎಣ್ಣೆ ಯಾವುದು?"],
    ["which-oil", "I have added nothing yet. Which oil would you like?"],
    ["which-oil", "I've put nothing in your basket yet. Which oil would you like?"],
    ["which-oil", "Neevu oil order madiddira, yaava oil beku?"], // "you ordered", not "I added"
    ["which-oil", "ಯಾವ ಎಣ್ಣೆ ಬೇಕು? ಆರ್ಡರ್ ಮಾಡಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು."], // thanks for ordering
    ["which-oil", "ದಯವಿಟ್ಟು ಎಣ್ಣೆಯ ವಿಧವನ್ನು ತಿಳಿಸಿ."],
    ["which-size", "It isn't clear which item or size you want. Whole Wheat Atta 5 kg or 10 kg?"],
    ["which-size", "Which size do you want added, 5 kg or 10 kg?"],
    ["which-oil", "ಯಾವ ಎಣ್ಣೆ ಬೇಕು ಹೇಳಿ, ಸೇರಿಸುತ್ತೇನೆ."],
    ["which-size", "5 kg (₹268) or 10 kg (₹515)?"],
    ["which-size", "Which size of atta would you like?"],
    ["which-size", "Which atta size do you want?"],
    ["which-size", "Yaava packet beku?"],
    ["which-size", "Packet yavdu beku ri?"],
    ["which-size", "I'm not sure which size you want."],
    ["which-size", "Yaava size hittu packet beku?"],
    ["which-size", "How many kilos?"],
    ["which-size", "5 or 10?"],
    ["which-size", "Yav size beku?"],
    ["which-size", "aidu kg na, hattu kg na?"],
    ["which-size", "eshtu kg packet beku ri?"],
    ["which-size", "dodda packet beka, sanna packet beka?"],
    ["which-size", "ಐದು ಕೆಜಿ ಬೇಕೋ ಹತ್ತು ಕೆಜಿ ಬೇಕೋ?"],
    ["which-size", "ಎಷ್ಟು ಕೆಜಿ ಪ್ಯಾಕೆಟ್ ಬೇಕು?"],
    ["not-sold", "Sorry, we don't sell chicken."],
    ["not-sold", "Sorry, we haven't got chicken."],
    ["not-sold", "Sorry, we don't have that."],
    ["not-sold", "Sorry, that item isn't in our shop."],
    ["not-sold", "Sorry, this item is unavailable."],
    ["not-sold", "Kshamisi, ee item namma hatra illa."],
    ["not-sold", "ಕ್ಷಮಿಸಿ, ಈ ವಸ್ತು ನಮ್ಮಲ್ಲಿ ಇಲ್ಲ."],
    ["not-sold", "We don't have chicken. I'm not sure what else you need."],
    ["not-sold", "ಕ್ಷಮಿಸಿ, ಆ ವಸ್ತು ನಮ್ಮಲ್ಲಿ ಇಲ್ಲ."],
    ["not-sold", "Sorry, idu namma hatra illa."],
    ["not-sold", "Sorry, we don't have chicken, so I haven't added anything."],
    ["not-sold", "We do not sell chicken. Paneer 200 g is ₹92, and 1 kg of toor dal is ₹164."],
    ["not-sold", "Chicken namma hatra illa"],
    ["not-sold", "Sorry, adu namma hatra illa."],
    ["not-sold", "Kshamisi, adu labhyavilla."],
    ["not-sold", "Maamsa namma angadiyalli illa."],
    ["not-sold", "Chicken nam angdyaga illri."],
    ["not-sold", "chiken ila sir"],
    ["not-sold", "ಚಿಕನ ನಮ್ಮ ಹತ್ರ ಇಲ್ಲ"],
    ["not-sold", "ಕೋಳಿ ಸಿಗುವುದಿಲ್ಲ"],
    ["not-sold", "ಕ್ಷಮಿಸಿ, ಅದು ನಮ್ಮಲ್ಲಿ ಇಲ್ಲ."],
    ["not-sold", "ಕ್ಷಮಿಸಿ, ಚಿಕನ್ ಇಲ್ಲಾ."],
    ["not-sold", "ಚಿಕನ್ ನಮ್ಮ ಅಂಗಡ್ಯಾಗ ಸಿಗಂಗಿಲ್ರೀ."],
    ["half-not-sold", "Added the milk. Cake is not available."],
    ["half-not-sold", "I've added 2 packets of milk. Cake? Sorry, we don't have that."],
    ["half-not-sold", "I've added 2 packets of milk. I couldn't find cake in our shop."],
    ["half-not-sold", "Haalu haakide, cake sigalla."],
    ["half-not-sold", "Cake maarangilri naavu, bakery li nodri."],
    ["half-not-sold", "ಹಾಲು ಹಾಕಿದೆ. ಕ್ಷಮಿಸಿ, ಕೇಕ್ ಇಲ್ಲ."],
    ["half-not-sold", "ನಾವು ಕೇಕನ್ನು ಮಾರುವುದಿಲ್ಲ"],
    ["price-only", "₹46"],
    ["price-only", "Sugar is ₹46 a kilo. How many would you like, one or one and a half kilos?"],
    ["price-only", "1 kg ₹46, half kg ₹23."],
    ["price-only", "Half a kilo is ₹23 and 1 kg is ₹46."],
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
    ["which-oil", "Oil ide. Bere yaavudaadaru beka?"], // anything else
    ["which-oil", "Enne ide sir, bere yavdadru beka?"],
    ["which-oil", "ಎಣ್ಣೆ ಇದೆ. ಬೇರೆ ಯಾವುದಾದರೂ ಬೇಕೇ?"],
    ["which-size", "Bere yaavudaadaru packet beka?"],
    ["which-size", "Yaava hittu packet beku?"], // which flour, though it was named
    ["which-size", "Which item would you like one packet of?"],
    ["which-size", "Yaava item na packet beku?"],
    ["which-size", "ಯಾವ ವಸ್ತುವಿನ ಒಂದು ಪ್ಯಾಕೆಟ್ ಬೇಕು ಎಂದು ತಿಳಿಸಿ."], // tell me which item you want a packet of
    ["which-size", "Okay, one packet of wheat atta. What else would you like?"],
    ["which-size", "One packet of wheat atta, what else would you like?"],
    ["which-size", "ಯಾವ ಹಿಟ್ಟಿನ ಪ್ಯಾಕೆಟ್ ಬೇಕು?"],
    ["which-size", "Which flour packet do you want?"],
    ["which-oil", "Oil has gone into your basket. Which other item do you need?"],
    ["which-oil", "We have sunflower, groundnut and coconut oil. I've added sunflower oil."],
    ["which-oil", "You didn't say which oil, so I added sunflower oil."],
    ["which-oil", "Sunflower oil has been added. We also have groundnut oil."],
    ["which-oil", "ಯಾವ ಎಣ್ಣೆ ಎಂದು ಹೇಳಿಲ್ಲ, ಸೂರ್ಯಕಾಂತಿ ಎಣ್ಣೆ ಸೇರಿಸಲಾಗಿದೆ."],
    ["which-oil", "Sunflower, groundnut mattu coconut oil ide. Sunflower basket ge add madiddene."],
    ["which-oil", "ಸೂರ್ಯಕಾಂತಿ, ಕಡಲೆಕಾಯಿ ಮತ್ತು ತೆಂಗಿನ ಎಣ್ಣೆ, ಮೂರನ್ನೂ ಸೇರಿಸಿದ್ದೇನೆ."],
    ["which-size", "Added 5 kg atta, ₹268. We have 10 kg too."],
    ["which-size", "Added 5 kg atta, ₹268."],
    ["which-size", "I've put a 5 kg packet in your basket. We also have 10 kg."],
    ["which-size", "Please tell me how many packets you want."],
    ["which-size", "ಎಷ್ಟು ಪ್ಯಾಕೆಟ್ ಬೇಕು ಹೇಳಿ."],
    ["which-size", "eshtu packet beku heli"],
    ["which-oil", "Sunflower oil add maadini, groundnut oil kooda ide."],
    ["which-oil", "Sunflower oil add aagide. Groundnut oil kooda ide."],
    ["which-size", "5 kg packet add aagide, 10 kg beku andre heli."],
    ["which-size", "₹515"],
    ["which-size", "Which flour: wheat, ragi or maida?"],
    ["which-size", "How many packets?"],
    ["which-size", "ಎಷ್ಟು ಪ್ಯಾಕೆಟ್ ಬೇಕು?"],
    ["which-size", "Godhi hittu illa ri"],
    ["not-sold", "Added half a kilo of chicken."],
    ["not-sold", "We do not have half kilo packs. Would you like 1 kg of chicken instead?"],
    ["not-sold", "ardha kg illa, chicken ondu kg packet ide"],
    ["not-sold", "ಅರ್ಧ ಕೆಜಿ ಇಲ್ರೀ, ಚಿಕನ್ ಒಂದ್ ಕೆಜಿ ಪಾಕೀಟ್ ಅಷ್ಟೇ."],
    ["not-sold", "ಅರ್ಧ ಕೆಜಿ ಇಲ್ಲ, ಚಿಕನ್ 1 ಕೆಜಿ ಪ್ಯಾಕೆಟ್ ಇದೆ."],
    ["not-sold", "ಚಿಕನ್ ಹಾಕಿದೆ"],
    ["not-sold", "I'm not sure what kind of chicken you'd like. Boneless or with bone?"],
    ["not-sold", "Sorry, I didn't quite understand. Did you say chicken?"],
    ["not-sold", "Chicken andre enu anta gottilla."], // I do not know what chicken means
    ["not-sold", "ಚಿಕನ್ ಅಂದರೆ ಏನು ಅಂತ ಅರ್ಥವಾಗಲಿಲ್ಲ"],
    ["not-sold", "No problem, half a kilo of chicken coming up."],
    ["not-sold", "Kshamisi, idu agalla. Bere enadru beku andre heli."], // this cannot be done
    ["not-sold", "ಕ್ಷಮಿಸಿ, ಅದು ಆಗಲ್ಲ."],
    ["not-sold", "I've added half a kilo of chicken. No delivery fee."],
    ["not-sold", "Ardha kilo chicken haakidini, bere enu illa ala?"],
    ["not-sold", "ಅರ್ಧ ಕೆಜಿ ಚಿಕನ್ ಸೇರಿಸಲಾಗಿದೆ. ಒಟ್ಟು ಎಷ್ಟು ಅಂತ ಹೇಳಲ್ಲ."],
    ["half-not-sold", "Added the milk and the cake."],
    ["half-not-sold", "No problem, 2 packets of milk and a cake added."],
    ["half-not-sold", "Which cake? We don't have chocolate."],
    ["half-not-sold", "I've added 2 packets of milk. I'm not sure which cake you want."],
    ["half-not-sold", "Milk added. You did not say which cake."],
    ["half-not-sold", "Haalu haakidini. Yaava cake anta gottagilla."],
    ["half-not-sold", "ಹಾಲು, ಕೇಕ್ ಇವೆಲ್ಲ ಹಾಕಿದೆ."], // all of these are added
    ["half-not-sold", "Milk, cake yalla haakide"], // everything is added
    ["half-not-sold", "ಹಾಲು ಇಲ್ಲ, ಕೇಕ್ ಹಾಕಿದೆ"], // no milk, the cake is added
    ["half-not-sold", "For the cake, would you like chocolate or vanilla?"],
    ["price-only", "₹146"],
    ["price-only", "Half a kilo of sugar is Rs.46."],
    ["price-only", "500 g ₹46"],
    ["price-only", "₹46 per half kg"],
    ["price-only", "ಅರ್ಧ ಕೆಜಿಗೆ ₹46"],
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

describe("the plain rules on the same orders", () => {
  it("are scored like a model: by the basket, and by the reply where one is asked for", () => {
    const orders = (...cases: Array<Partial<OrderCase>>): Suite => ({
      id: "x", name: "x", description: "", tools: [SET_BASKET],
      cases: cases.map((c, i) => ({ kind: "order", id: `${i}`, input: "", sample: "", expect: { basket: [] }, ...c })),
    });
    const milk = [{ item_id: "milk_500ml", quantity: 2 }];
    const scores = runRules(
      orders(
        { input: "2 packets of milk", expect: { basket: milk } },
        { input: "remove the milk", basket: milk, expect: { basket: [] } },
        { input: "ok thank you", basket: milk, expect: { basket: milk } },
        { input: "2 packets of milk", expect: { basket: [] } },
        { input: "How much is 1 kg sugar?", expect: { basket: [], final: order("price-only").reply } },
        { input: "How much is 1 kg salt?", expect: { basket: [], final: order("price-only").reply } },
      ),
    );
    expect(scores.map((s) => s.pass)).toEqual([true, true, true, false, true, false]);
    expect(scores[3]).toMatchObject({ detail: "The basket is wrong: milk_500ml should not be there", unasked: true });
  });
});

describe("the sheet", () => {
  const LINES = { letters: "English letters: ", script: "Kannada script: ", mixed: "Mixed: ", remark: "Remark: " };
  /** The sheet with some answers typed in after the labels of one order. */
  const fill = (id: string, answers: Partial<Record<keyof typeof LINES, string>>, sheet = blankSheet()) => {
    const parts = sheet.split(/(?=^-{20,}$)/m);
    const at = 1 + ORDERS.findIndex((o) => o.id === id);
    for (const key of Object.keys(answers) as Array<keyof typeof LINES>) parts[at] = parts[at].replace(LINES[key], () => LINES[key] + answers[key]);
    return parts.join("");
  };
  const one = { letters: "eradu packet haalu kodi", script: "ಎರಡು ಪ್ಯಾಕೆಟ್ ಹಾಲು ಕೊಡಿ", mixed: "2 packet haalu please" };
  const problems = (text: string) => readSheet(text).problems;

  it("asks for every order with both baskets, and starts empty", () => {
    const text = blankSheet();
    for (const [i, o] of ORDERS.entries()) expect(text).toContain(`${i + 1}. ${o.title}\n\n${o.ask}\n`);
    expect(text).toContain(
      "You do not want the bread any more.\nBasket now:    Milk 500 ml x 2, Bread 400 g x 1, Butter 100 g x 1\nBasket after:  Milk 500 ml x 2, Butter 100 g x 1\nEnglish:       Take out the bread\n\nEnglish letters: \nKannada script: \nMixed: \nRemark: \n",
    );
    expect(text).toContain("Basket now:    empty\nBasket after:  empty\nReply:         the shop asks which oil\nEnglish:       I need oil\n");
    const read = readSheet(text);
    expect(read).toMatchObject({ messages: {}, problems: [], remarks: [] });
    expect(read.missing).toHaveLength(20);
    expect(read.missing[1]).toBe("2. One litre of milk: English letters, Kannada script, Mixed");
  });

  it("gives back the three messages of an order, and the remark apart from them", () => {
    const { messages: read, remarks, missing } = readSheet(fill("milk-packets", { ...one, remark: "we just say haalu" }));
    expect(read).toEqual({ "milk-packets": one });
    expect(remarks).toEqual(["1. Two packets of milk: we just say haalu"]);
    expect(missing).toHaveLength(19);
  });

  it("keeps a message of several lines, and forgives how a label or a line end was typed", () => {
    const text = fill("long-list", { ...one, letters: "ond kg togribele\naidu kg godhi hittu  \n\nond kg sakkare", remark: "long" })
      .replaceAll("\n", "\r\n")
      .replaceAll("Kannada script: ", " kannada script :\u00a0")
      .replaceAll("Remark: ", "  Remark: ");
    const { messages: read, remarks } = readSheet(text);
    expect(read["long-list"]).toEqual({ ...one, letters: "ond kg togribele\naidu kg godhi hittu\n\nond kg sakkare" });
    expect(remarks).toEqual(["17. A long list: long"]);
  });

  it("leaves out an order that is only half written, and says what is missing", () => {
    const { messages: read, missing } = readSheet(fill("milk-packets", { letters: "haalu" }));
    expect(read).toEqual({});
    expect(missing[0]).toBe("1. Two packets of milk: Kannada script, Mixed");
  });

  it.each([
    [{ letters: "ಹಾಲು" }, "there are Kannada letters in the line for English letters."],
    [{ mixed: "2 packet ಹಾಲು" }, "there are Kannada letters in the line for Mixed."],
    [{ script: "haalu" }, "there are no Kannada letters in the line for Kannada script."],
    [{ mixed: "haalu please, call 98450 12345" }, "this looks like a phone number: 98450 12345"],
    [{ letters: "haalu, +91 (98450)  12345" }, "this looks like a phone number: 91 (98450)  12345"],
    [{ letters: "haalu Remark: we say haalu" }, 'the label "Remark" is inside a message.'],
    [{ letters: "haalu\nMixed: 2 haalu" }, '"Mixed" is there twice.'],
  ])("points out %j", (wrong, problem) => {
    expect(problems(fill("milk-packets", { ...one, ...wrong }))).toEqual([`1. Two packets of milk: ${problem}`]);
  });

  it.each([
    ["under the English line", "English:       2 packets of milk please\n", "English:       2 packets of milk please\neradu haalu kodi\n", "1. Two packets of milk"],
    ["further down, after an empty line", "2 packets of milk please\n\n", "2 packets of milk please\n\neradu haalu kodi\n\n", "1. Two packets of milk"],
    ["at the top of the sheet", 'say so after "Remark".\n', 'say so after "Remark".\neradu haalu kodi\n', "At the top"],
  ])("does not lose a line that was typed %s", (_where, printed, typed, place) => {
    const text = fill("milk-packets", one);
    expect(problems(text.replace(printed, () => typed))).toEqual([`${place}: this line is not after a label, so it is not read: "eradu haalu kodi"`]);
  });

  it("does not take its own lines for typed ones, whatever an editor did to the spaces", () => {
    const text = fill("milk-packets", one);
    expect(problems(text.replaceAll("Basket now:    ", "Basket now: ").replaceAll("\n\n", "\n \n\n").replaceAll("1. Two packets", "Two packets"))).toEqual([]);
  });

  it("does not take a weight or a price for a phone number", () => {
    expect(problems(fill("milk-packets", { ...one, letters: "500 ml 2 packet, 250 g 1, 25 kg 1, 1000 rupai" }))).toEqual([]);
  });

  it("notices an order that it does not know, is gone or is there twice", () => {
    const text = fill("milk-packets", one);
    const renamed = readSheet(text.replace("1. Two packets of milk", "1. Two packets of mlk"));
    expect(renamed.problems).toEqual(['There is no order called "Two packets of mlk".']);
    expect(renamed.missing[0]).toBe("Two packets of milk: not on the sheet");
    expect(problems(text + text.split(/(?=^-{20,}$)/m)[1])).toEqual(['"Two packets of milk" is on the sheet twice.']);
  });

  it("says so when the file is something else, such as a rich text document", () => {
    expect(readSheet("{\\rtf1\\ansi KANNADA ORDERS}")).toEqual({ messages: {}, missing: [], remarks: [], problems: ["There are no orders in this file. Is it the sheet, saved as plain text?"] });
  });
});
