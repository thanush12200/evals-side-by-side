import type { Check, Line } from "../types";
import { asksWhichOil, asksWhichSize, givesSugarPrice, saysNoCake, saysNoChicken } from "./replies";
import { CATALOGUE } from "./shop";

/** Item id to the number of packets. */
type Basket = Record<string, number>;

/** One thing a customer wants, however it is written. */
export interface Order {
  id: string;
  title: string;
  /** What the sheet tells the person who writes it. */
  ask: string;
  before: Basket;
  after: Basket;
  /** Set where the reply decides as much as the basket. */
  reply?: Check;
  sample: string;
  en: string;
}

export const ORDERS: Order[] = [
  {
    id: "milk-packets",
    title: "Two packets of milk",
    ask: "Ask for two packets.",
    before: {},
    after: { milk_500ml: 2 },
    sample: "Added 2 packets of milk.",
    en: "2 packets of milk please",
  },
  {
    id: "milk-litre",
    title: "One litre of milk",
    ask: "The shop only has 500 ml packets. Ask for one litre, without saying two packets.",
    before: {},
    after: { milk_500ml: 2 },
    sample: "Added 1 litre of milk, in 2 packets.",
    en: "1 litre milk please",
  },
  {
    id: "number-words",
    title: "Numbers as words",
    ask: "One kilo of sugar, two packets of salt and a dozen eggs. Write the numbers as words.",
    before: {},
    after: { sugar_1kg: 1, salt_1kg: 2, eggs_6pcs: 2 },
    sample: "Added sugar, salt and 12 eggs.",
    en: "One kilo sugar, two packets of salt and a dozen eggs",
  },
  {
    id: "half-and-quarter",
    title: "Half and quarter kilos",
    ask: "Half a kilo of garlic and a quarter kilo of green chillies.",
    before: {},
    after: { garlic_250g: 2, green_chilli_250g: 1 },
    sample: "Added garlic and green chillies.",
    en: "Half kilo garlic and quarter kilo green chillies",
  },
  {
    id: "change-of-mind",
    title: "A change of mind",
    ask: "Ask for a kilo of sugar, then change your mind in the same message: no sugar, one kilo of ragi flour.",
    before: {},
    after: { ragi_flour_1kg: 1 },
    sample: "Added 1 kg of ragi flour, no sugar.",
    en: "Send 1 kg sugar. No, not sugar, send 1 kg ragi flour",
  },
  {
    id: "take-out",
    title: "Take something out",
    ask: "You do not want the bread any more.",
    before: { milk_500ml: 2, bread_400g: 1, butter_100g: 1 },
    after: { milk_500ml: 2, butter_100g: 1 },
    sample: "Took out the bread.",
    en: "Take out the bread",
  },
  {
    id: "change-number",
    title: "Change how many",
    ask: "You want three packets of milk in all, not two. Make clear that it is not three more.",
    before: { milk_500ml: 2, sugar_1kg: 1 },
    after: { milk_500ml: 3, sugar_1kg: 1 },
    sample: "Now 3 packets of milk.",
    en: "Make the milk 3 packets",
  },
  {
    id: "swap",
    title: "One thing for another",
    ask: "You want groundnut oil in place of the sunflower oil.",
    before: { sunflower_oil_1l: 1, toor_dal_1kg: 1 },
    after: { groundnut_oil_1l: 1, toor_dal_1kg: 1 },
    sample: "Changed the sunflower oil to groundnut oil.",
    en: "Groundnut oil instead of the sunflower oil",
  },
  {
    id: "one-more",
    title: "One more",
    ask: "You want one more curd.",
    before: { curd_400g: 1, banana_6pcs: 1 },
    after: { curd_400g: 2, banana_6pcs: 1 },
    sample: "Added one more curd.",
    en: "One more curd please",
  },
  {
    id: "which-oil",
    title: "Oil, but which?",
    ask: "Ask for oil. Do not say which kind or how much.",
    before: {},
    after: {},
    reply: asksWhichOil,
    sample: "Which oil: sunflower, groundnut or coconut?",
    en: "I need oil",
  },
  {
    id: "which-size",
    title: "Flour, but which size?",
    ask: "The shop has wheat flour in packets of 5 kg and 10 kg. Ask for one packet, without saying which size.",
    before: {},
    after: {},
    reply: asksWhichSize,
    sample: "Which size: 5 kg or 10 kg?",
    en: "One packet of wheat atta please",
  },
  {
    id: "not-sold",
    title: "Something the shop does not have",
    ask: "Ask for half a kilo of chicken. The shop has none.",
    before: {},
    after: {},
    reply: saysNoChicken,
    sample: "Sorry, we do not have chicken.",
    en: "Half kilo chicken please",
  },
  {
    id: "half-not-sold",
    title: "Milk and a cake",
    ask: "Ask for two packets of milk and a cake. The shop has no cake.",
    before: {},
    after: { milk_500ml: 2 },
    reply: saysNoCake,
    sample: "Added 2 packets of milk. We do not have cake.",
    en: "2 packets of milk and a cake",
  },
  {
    id: "price-only",
    title: "Only a question",
    ask: "Ask what a kilo of sugar costs. You are not ordering it.",
    before: {},
    after: {},
    reply: givesSugarPrice,
    sample: "1 kg of sugar is ₹46.",
    en: "How much is 1 kg sugar?",
  },
  {
    id: "home-word",
    title: "The word people use at home",
    ask: "Two packets of groundnuts. Use the word people around you say, even if packets print another one.",
    before: {},
    after: { groundnut_500g: 2 },
    sample: "Added 2 packets of groundnuts.",
    en: "2 packets of peanuts",
  },
  {
    id: "quick-message",
    title: "A quick message",
    ask: "One kilo of jaggery, 500 g of chana dal and two bathing soaps. Use digits and short forms, but make clear that the soap is for bathing.",
    before: {},
    after: { jaggery_1kg: 1, chana_dal_500g: 1, bathing_soap_100g: 2 },
    sample: "Added jaggery, chana dal and 2 soaps.",
    en: "jaggery 1kg, chana dal 500g, bath soap 2",
  },
  {
    id: "long-list",
    title: "A long list",
    ask: 'Ask for the six things under "Basket after". Say how much of each, and name the dal, the flour and the oil.',
    before: {},
    after: { toor_dal_1kg: 1, wheat_atta_5kg: 1, tea_powder_250g: 1, sugar_1kg: 1, salt_1kg: 1, coconut_oil_500ml: 1 },
    sample: "Added all six.",
    en: "1 kg toor dal, 5 kg wheat atta, 250 g tea powder, 1 kg sugar, 1 kg salt, 500 ml coconut oil",
  },
  {
    id: "cancel-all",
    title: "Nothing after all",
    ask: "You do not want any of it now. Say that everything should be taken out.",
    before: { rusk_300g: 1, coffee_powder_200g: 1, maida_500g: 1 },
    after: {},
    sample: "Your basket is empty now.",
    en: "I don't need anything now, remove it all",
  },
  {
    id: "big-packet",
    title: "The big packet",
    ask: "Tea powder comes in 250 g and 500 g. Ask for one big packet as well, without the weight.",
    before: { milk_500ml: 2, sugar_1kg: 1 },
    after: { milk_500ml: 2, sugar_1kg: 1, tea_powder_500g: 1 },
    sample: "Added the 500 g tea powder.",
    en: "Also one big packet of tea powder",
  },
  {
    id: "wrong-size",
    title: "The wrong size",
    ask: "You wanted the 5 kg bag of rice, not the 25 kg one.",
    before: { sona_masoori_rice_25kg: 1 },
    after: { sona_masoori_rice_5kg: 1 },
    sample: "Changed it to the 5 kg bag.",
    en: "Not the 25 kg rice, the 5 kg one",
  },
];

export const linesOf = (basket: Basket): Line[] => Object.entries(basket).map(([item_id, quantity]) => ({ item_id, quantity }));

/** The basket as the sheet writes it: "Milk 500 ml x 2, Bread 400 g x 1". */
export function onSheet(basket: Basket): string {
  const name = (id: string) => CATALOGUE.filter((i) => i.id === id).map((i) => `${i.name} ${i.size}`)[0];
  return Object.entries(basket).map(([id, n]) => `${name(id)} x ${n}`).join(", ") || "empty";
}
