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

/** A call that does what is expected. The demo models make it, and the tests use it to prove a case can be passed. */
export function exampleCall(call: ExpectedCall): { name: string; args: Record<string, unknown> } {
  return { name: call.name, args: { ...call.args, ...Object.fromEntries(Object.entries(call.check ?? {}).map(([k, check]) => [k, exampleText(check)])) } };
}

/** What a check looks for, as the end of "an answer that …". */
function predicate(check: Check): string {
  if (check.type === "exact") return `is "${check.value}"`;
  if (check.type === "any_of") return `contains ${check.values.map((v) => `"${v}"`).join(" or ")}`;
  return check.type === "json" ? `is JSON with ${describeCheck(check)}` : describeCheck(check);
}

/** What a case expects, in one line a person can read. */
export function describeExpectation(c: Case): string {
  if (c.kind === "text") return describeCheck(c.check);
  const calls = c.expect.calls.length ? c.expect.calls.map(describeCall).join(c.expect.order === "strict" ? ", then " : " and ") : "no tool call";
  if (c.expect.final) {
    const answer = `an answer that ${predicate(c.expect.final)}`;
    return c.expect.calls.length ? `${calls}, then ${answer}` : `no tool call, and ${answer}`;
  }
  return calls;
}
