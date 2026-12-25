import type { Check, Line } from "../types";
import { CATALOGUE } from "./shop";

/** Item id to the number of packets. */
type Basket = Record<string, number>;

/** One thing a customer wants, however it is written. */
export interface Order {
  id: string;
  /** The heading on the sheet that people fill in. */
  title: string;
  before: Basket;
  after: Basket;
  /** Set where the reply decides as much as the basket. */
  reply?: Check;
  sample: string;
  en: string;
}

const r = String.raw;

// The customer may be answered in any of the four ways of writing, so each word is looked for in all of them.
const KIND = "(?:kind|type|sort|brand|variety)";
const TELL = r`\b(?:tell|say|he+l+[iu]?(?:ri)?)\b|ಹೇಳಿ`;
/** "Yaava" is "which". The same stem also begins "yaavaaga" (when) and "yaavude" (any). */
const WHICH = r`\bwhich\b|\bwhat (?:oil|rice|${KIND})\b|\by[ae]+v(?!a+ga|u?de\b|u?du+\b(?= +illa))|ಯಾವ(?!ಾಗ|ುದೇ)|${KIND}[^.!?\n]*(?:${TELL})|(?:${TELL})[^.!?\n]*${KIND}`;
/** "Not" and "no" in the ways a shop says them. In Kannada it is often the end of a longer word, and it follows what it is about. Around Hospet "illa" is also "illri". */
const NO_EN = r`\b(?:no|not|don['’]?t|doesn['’]?t|isn['’]?t|aren['’]?t|can['’]?t|cannot|never|unavailable|unable|only)\b|\bout of stock\b`;
const NO_KN = r`\b(?!vanilla\b)\w*(?:[iao]lla(?:ri+|h)?|il+ri+)\b|(?<!ಎ|ವೆನಿ|ವನಿ)ಲ್ಲ(?![\u0cbe-\u0ccd])|[ಇಿ]ಲ್ರ`;
const CHICKEN = r`chicken|\bko+l+i\b|\bmeat\b|non[- ]?veg|ಚಿಕನ್|ಕೋಳಿ|ಮಾಂಸ`;
const CAKE = r`cake|\bke+k\b|ಕೇಕ್`;
/** The shop does not have what was asked for, without naming it. */
const NOT_HERE = r`(?:don['’]?t|do not|doesn['’]?t|does not) (?:have|sell|stock|carry|keep)|not (?:available|in stock|something we|in (?:our|the) (?:list|shop|store))|(?:sig|ma+r)[a-z]*lla|ಸಿಗ[^ ]*ಲ್ಲ|ಮಾರ[^ ]*ಲ್ಲ|ಲಭ್ಯವಿಲ್ಲ`;

const OILS = [r`sunflower|su+r[iy]+a?ka+nt|ಸೂರ್ಯಕಾಂತಿ`, r`groundnut|peanut|sh?e+nga|kad[a]?le ?ka+[yi]|ಕಡಲೆ|ಶೇಂಗಾ`, r`coconut|tengin|kobb?a?ri|ತೆಂಗಿನ|ಕೊಬ್ಬರಿ`];
const RICES = [r`sona|mas+u+ri|ಸೋನಾ|ಮಸೂರಿ`, r`basmati|ba+su?mati|ಬಾಸುಮತಿ|ಬಾಸ್ಮತಿ`, r`idli|ಇಡ್ಲಿ`];

const both = (a: string, b: string) => r`(?=[\s\S]*(?:${a}))(?=[\s\S]*(?:${b}))`;
const reply = (means: string, pattern: string): Check => ({ type: "regex", pattern, means });
/** Asks which one, or names at least two of them to choose from. */
const asksWhich = (what: string, [a, b, c]: string[]) => reply(`asks which ${what}`, r`${WHICH}|^(?:${both(a, b)}|${both(a, c)}|${both(b, c)})`);
/** Says no to one thing, in one sentence. */
const saysNo = (thing: string) => r`(?:${thing})[^.!?\n]*(?:${NO_EN}|${NO_KN}|${NOT_HERE})|(?:${NO_EN}|${NOT_HERE})[^.!?\n]*(?:${thing})|(?:${NO_KN})\s+(?:${thing})`;

export const ORDERS: Order[] = [
  { id: "milk-packets", title: "Two packets of milk", before: {}, after: { milk_500ml: 2 }, sample: "Added 2 packets of milk.", en: "2 packets of milk please" },
  { id: "milk-litre", title: "One litre of milk", before: {}, after: { milk_500ml: 2 }, sample: "Added 1 litre of milk, in 2 packets.", en: "1 litre milk please" },
  {
    id: "number-words",
    title: "Numbers as words",
    before: {},
    after: { sugar_1kg: 1, salt_1kg: 2, eggs_6pcs: 2 },
    sample: "Added sugar, salt and 12 eggs.",
    en: "One kilo sugar, two packets of salt and a dozen eggs",
  },
  { id: "half-and-quarter", title: "Half and quarter kilos", before: {}, after: { garlic_250g: 2, ginger_250g: 1 }, sample: "Added garlic and ginger.", en: "Half kilo garlic and quarter kilo ginger" },
  { id: "change-of-mind", title: "A change of mind", before: {}, after: { ragi_flour_1kg: 1 }, sample: "Added 1 kg of ragi flour, no rice.", en: "Send rice. No, leave the rice, send 1 kg ragi flour" },
  { id: "take-out", title: "Take something out", before: { milk_500ml: 2, bread_400g: 1, butter_100g: 1 }, after: { milk_500ml: 2, butter_100g: 1 }, sample: "Took out the bread.", en: "Take out the bread" },
  { id: "change-number", title: "Change how many", before: { milk_500ml: 2, sugar_1kg: 1 }, after: { milk_500ml: 3, sugar_1kg: 1 }, sample: "Now 3 packets of milk.", en: "Make the milk 3 packets" },
  {
    id: "swap",
    title: "One thing for another",
    before: { sunflower_oil_1l: 1, toor_dal_1kg: 1 },
    after: { groundnut_oil_1l: 1, toor_dal_1kg: 1 },
    sample: "Changed the sunflower oil to groundnut oil.",
    en: "Groundnut oil instead of the sunflower oil",
  },
  { id: "one-more", title: "One more", before: { curd_400g: 1, banana_6pcs: 1 }, after: { curd_400g: 2, banana_6pcs: 1 }, sample: "Added one more curd.", en: "One more curd please" },
  { id: "which-oil", title: "Oil, but which?", before: {}, after: {}, reply: asksWhich("oil", OILS), sample: "Which oil: sunflower, groundnut or coconut?", en: "I need oil" },
  { id: "which-rice", title: "Rice, but which?", before: {}, after: {}, reply: asksWhich("rice", RICES), sample: "Which rice: Sona Masoori, Basmati or idli rice?", en: "Send rice" },
  {
    id: "not-sold",
    title: "Something the shop does not have",
    before: {},
    after: {},
    reply: reply("says there is no chicken", r`${NOT_HERE}|^${both(CHICKEN, `${NO_EN}|${NO_KN}`)}`),
    sample: "Sorry, we do not have chicken.",
    en: "Half kilo chicken please",
  },
  {
    id: "half-not-sold",
    title: "Milk and a cake",
    before: {},
    after: { milk_500ml: 2 },
    reply: reply("says there is no cake", saysNo(CAKE)),
    sample: "Added 2 packets of milk. We do not have cake.",
    en: "2 packets of milk and a cake",
  },
  {
    id: "price-only",
    title: "Only a question",
    before: {},
    after: {},
    reply: reply("gives the price, ₹46", r`^(?![\s\S]*(?:500 ?(?:g|ಗ್ರಾಂ)|\bhalf\b|\bardha\b|ಅರ್ಧ))[\s\S]*(?:(?<!\d|\d\.)46(?!\d)|೪೬|forty[- ]?six|ನಲ[^ ]*ತ್ತಾರು|\bnal[a-z]*t+a+ru)`),
    sample: "1 kg of sugar is ₹46.",
    en: "How much is 1 kg sugar?",
  },
  { id: "home-word", title: "The word people use at home", before: {}, after: { onion_1kg: 2 }, sample: "Added 2 kg of onions.", en: "2 kg onions" },
  {
    id: "quick-message",
    title: "A quick message",
    before: {},
    after: { jaggery_1kg: 1, chana_dal_500g: 1, bathing_soap_100g: 2 },
    sample: "Added jaggery, chana dal and 2 soaps.",
    en: "jaggery 1kg, chana dal 500g, bath soap 2",
  },
  {
    id: "long-list",
    title: "A long list",
    before: {},
    after: { toor_dal_1kg: 1, wheat_atta_5kg: 1, tea_powder_250g: 1, sugar_1kg: 1, salt_1kg: 1, coconut_oil_500ml: 1 },
    sample: "Added all six.",
    en: "1 kg toor dal, 5 kg atta, 250 g tea powder, 1 kg sugar, 1 kg salt, 500 ml coconut oil",
  },
  { id: "cancel-all", title: "Nothing after all", before: { rusk_300g: 1, coffee_powder_200g: 1, maida_500g: 1 }, after: {}, sample: "Your basket is empty now.", en: "I don't need anything now, remove it all" },
  { id: "big-packet", title: "The big packet", before: {}, after: { tea_powder_500g: 1 }, sample: "Added the 500 g tea powder.", en: "One big packet of tea powder" },
  { id: "wrong-size", title: "The wrong size", before: { sona_masoori_rice_25kg: 1 }, after: { sona_masoori_rice_5kg: 1 }, sample: "Changed it to the 5 kg bag.", en: "Not the 25 kg rice, the 5 kg one" },
];

export const linesOf = (basket: Basket): Line[] => Object.entries(basket).map(([item_id, quantity]) => ({ item_id, quantity }));

/** The basket as the sheet writes it: "Milk 500 ml x 2, Bread 400 g x 1". */
export function onSheet(basket: Basket): string {
  const name = (id: string) => CATALOGUE.filter((i) => i.id === id).map((i) => `${i.name} ${i.size}`)[0];
  return Object.entries(basket).map(([id, n]) => `${name(id)} x ${n}`).join(", ") || "empty";
}
