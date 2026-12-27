import { isLines, listBasket, SET_BASKET } from "./orders";
import type { Case, Check, ExpectedCall } from "./types";

export function describeCheck(check: Check): string {
  switch (check.type) {
    case "exact":
      return check.value;
    case "contains":
      return `contains "${check.value}"`;
    case "any_of":
      return check.values.join(" or ");
    case "regex":
      return check.means ?? `matches /${check.pattern}/`;
    case "json":
      return JSON.stringify(check.value);
  }
}

export function describeCall(call: ExpectedCall): string {
  if (call.name === SET_BASKET.name && isLines(call.args?.items)) return `${call.name}(${listBasket(call.args.items)})`;
  const args = [
    ...Object.entries(call.args ?? {}).map(([k, v]) => `${k}: ${JSON.stringify(v)}`),
    ...Object.entries(call.check ?? {}).map(([k, check]) => `${k}: ${describeCheck(check)}`),
  ];
  return `${call.name}(${args.join(", ")})`;
}

/** Text that passes a check, as far as the check itself gives one away. */
function exampleText(check: Check): string {
  if (check.type === "exact" || check.type === "contains") return check.value;
  return check.type === "any_of" ? check.values[0] : "";
}

/**
 * A call that does what is expected. The demo models make it, and the tests use it to prove a case can be passed.
 * An argument whose check gives no example away is left out.
 */
export function exampleCall(call: ExpectedCall): { name: string; args: Record<string, unknown> } {
  const examples = Object.entries(call.check ?? {}).map(([k, check]) => [k, exampleText(check)]);
  return { name: call.name, args: { ...call.args, ...Object.fromEntries(examples.filter(([, text]) => text)) } };
}

/** What a check looks for, as the end of "an answer that …". */
function predicate(check: Check): string {
  if (check.type === "exact") return `is "${check.value}"`;
  if (check.type === "any_of") return `contains ${check.values.map((v) => `"${v}"`).join(" or ")}`;
  return check.type === "json" ? `is JSON with ${describeCheck(check)}` : describeCheck(check);
}

/** What a model is shown besides the message: the basket it starts from, if there is anything in it. */
export function describeStart(c: Case): string | undefined {
  return c.kind === "order" && c.basket?.length ? `Basket now: ${listBasket(c.basket)}` : undefined;
}

/** What a case expects, in one line a person can read. */
export function describeExpectation(c: Case): string {
  if (c.kind === "text") return describeCheck(c.check);
  if (c.kind === "order") {
    const basket = c.expect.basket.length ? `a basket of ${listBasket(c.expect.basket)}` : "an empty basket";
    return c.expect.final ? `${basket}, and an answer that ${predicate(c.expect.final)}` : basket;
  }
  const calls = c.expect.calls.length ? c.expect.calls.map(describeCall).join(c.expect.order === "strict" ? ", then " : " and ") : "no tool call";
  if (c.expect.final) {
    const answer = `an answer that ${predicate(c.expect.final)}`;
    return c.expect.calls.length ? `${calls}, then ${answer}` : `no tool call, and ${answer}`;
  }
  return calls;
}
