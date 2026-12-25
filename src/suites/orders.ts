import type { ToolDef } from "@/core/types";
import type { Case, Line } from "./types";

/** The one tool of an order case. It replaces the basket, so the last call tells what the customer ends up with. */
export const SET_BASKET: ToolDef = {
  name: "set_basket",
  description: "Replace the customer's whole basket. List every item it should hold afterwards, including the ones that stay as they are. An empty list empties it.",
  parameters: {
    type: "object",
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: { item_id: { type: "string" }, quantity: { type: "integer", description: "Number of packets" } },
          required: ["item_id", "quantity"],
        },
      },
    },
    required: ["items"],
  },
};

/** What the tool answers. It says nothing about the basket being right. */
export const BASKET_SET = "The basket is set.";

export function listBasket(lines: Line[]): string {
  return lines.length ? lines.map((l) => `${l.quantity} x ${l.item_id}`).join(", ") : "empty";
}

/** What the model is sent as the user's message. */
export function askedOf(c: Case): string {
  return c.kind === "order" ? `Basket now: ${listBasket(c.basket ?? [])}\n\nMessage from the customer: ${c.input}` : c.input;
}

/** Whether a value can be read as the items of a basket. */
export function isLines(v: unknown): v is Line[] {
  return Array.isArray(v) && v.every((l) => typeof l?.item_id === "string" && Number.isInteger(l.quantity));
}
