import { SET_BASKET } from "../orders";
import type { Suite } from "../types";
import written from "./messages.json";
import { linesOf, ORDERS } from "./orders";
import { SYSTEM } from "./shop";

/** One order as a person wrote it. */
export interface Message {
  letters: string;
  script: string;
  mixed: string;
}
/** By the id of the order. */
export type Messages = Partial<Record<string, Message>>;

/** The ways of writing, and the name each has on the page. */
const WAYS = [
  { id: "english", name: "English" },
  { id: "script", name: "Kannada script" },
  { id: "letters", name: "Kannada in English letters" },
  { id: "mixed", name: "Kannada and English mixed" },
] as const;

/**
 * The orders as four test sets, one for each way of writing. A case has the same id in all four, so an order can be
 * compared across them. There are none until a person has written every order.
 */
export function ordersIn(messages: Messages): Suite[] {
  if (!ORDERS.every((o) => messages[o.id])) return [];
  return WAYS.map((way) => ({
    id: `orders-${way.id}`,
    name: `Kannada orders: ${way.name}`,
    description: `${ORDERS.length} messages to a made-up grocery shop, whose list has each name in English and in Kannada script. Each passes when the basket ends up exactly right, and when something has to be said, that too. The language of the reply is not checked.`,
    system: SYSTEM,
    tools: [SET_BASKET],
    cases: ORDERS.map((o) => ({
      kind: "order",
      id: o.id,
      input: way.id === "english" ? o.en : messages[o.id]![way.id],
      basket: linesOf(o.before),
      expect: { basket: linesOf(o.after), final: o.reply },
      sample: o.sample,
      note: o.title,
    })),
  }));
}

export const ORDER_SUITES = ordersIn(written as Messages);
