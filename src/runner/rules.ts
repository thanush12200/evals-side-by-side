import type { Score } from "@/scorers";
import { takeOrder } from "@/suites/kannada/rules";
import { SET_BASKET } from "@/suites/orders";
import type { Suite } from "@/suites/types";
import { scoreCell } from "./index";

/** The plain rules on a set of orders, scored exactly like a model. They always answer the same, so once is enough. */
export function runRules(suite: Suite): Score[] {
  return suite.cases.map((c) => {
    const { basket, reply } = takeOrder(c.input, (c.kind === "order" && c.basket) || []);
    return scoreCell(suite, c, { output: reply, toolCalls: basket ? [{ id: "rules", name: SET_BASKET.name, args: { items: basket } }] : [] });
  });
}
