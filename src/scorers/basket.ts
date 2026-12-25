import type { ToolCall, ToolDef } from "@/core/types";
import { SET_BASKET } from "@/suites/orders";
import type { Line, OrderCase } from "@/suites/types";
import type { Score } from "./index";
import { misuse } from "./tools";

function count(lines: Line[]): (id: string) => number {
  return (id) => lines.filter((l) => l.item_id === id).reduce((n, l) => n + l.quantity, 0);
}

/** Decide whether a customer ends up with the right basket. */
export function scoreBasket(calls: ToolCall[], c: OrderCase, tools: ToolDef[]): Score {
  const unusable = misuse(calls, tools);
  if (unusable) return { pass: false, detail: unusable };

  const before = c.basket ?? [];
  const last = calls.findLast((call) => call.name === SET_BASKET.name);
  const after = last ? (last.args as { items: Line[] }).items : before;
  const [had, wants, got] = [before, c.expect.basket, after].map(count);

  const wrong = [...new Set([...c.expect.basket, ...after].map((l) => l.item_id))].filter((id) => got(id) !== wants(id));
  if (wrong.length === 0) return { pass: true, detail: last ? "The basket is right" : "Left the basket as it was, as expected" };

  const differences = wrong.map((id) => {
    if (wants(id) === 0) return `${id} should not be there`;
    return got(id) === 0 ? `${id} is missing` : `${id} should be ${wants(id)}, got ${got(id)}`;
  });
  return {
    pass: false,
    detail: `${last ? "The basket is wrong" : "Did not change the basket"}: ${differences.join("; ")}`,
    // The right basket leaves this item alone. The wrong size of the right thing counts as well.
    unasked: wrong.some((id) => wants(id) === had(id)) || undefined,
  };
}
