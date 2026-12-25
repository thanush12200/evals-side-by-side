import type { ToolCall, ToolDef } from "@/core/types";
import type { CallExpectation, ExpectedCall } from "@/suites/types";
import { matchesPartial, type Score } from "./index";

type Schema = Record<string, unknown>;

function typeOk(type: string, v: unknown): boolean {
  switch (type) {
    case "string":
      return typeof v === "string";
    case "number":
      return typeof v === "number" && Number.isFinite(v);
    case "integer":
      return typeof v === "number" && Number.isInteger(v);
    case "boolean":
      return typeof v === "boolean";
    case "array":
      return Array.isArray(v);
    case "object":
      return v !== null && typeof v === "object" && !Array.isArray(v);
    case "null":
      return v === null;
    default:
      return true;
  }
}

const TYPE_WORDS: Record<string, string> = {
  string: "a string",
  number: "a number",
  integer: "a whole number",
  boolean: "true or false",
  array: "a list",
  object: "an object",
  null: "null",
};

/**
 * Check a value against the part of JSON Schema that tool definitions use:
 * type, enum, required, properties, additionalProperties: false, and items.
 * Returns one plain sentence per problem, or an empty list when the value fits.
 */
export function validateArgs(schema: Schema, value: unknown, path = ""): string[] {
  const here = path ? `"${path}"` : "the arguments";
  const type = typeof schema.type === "string" ? schema.type : undefined;
  if (type && !typeOk(type, value)) {
    return [`${here} should be ${TYPE_WORDS[type] ?? type}`];
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    return [`${here} should be one of ${schema.enum.join(", ")}`];
  }
  const problems: string[] = [];
  if (value !== null && typeof value === "object" && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    const props = (schema.properties ?? {}) as Record<string, Schema>;
    for (const key of (schema.required as string[] | undefined) ?? []) {
      if (!(key in obj)) problems.push(`"${path ? `${path}.` : ""}${key}" is required`);
    }
    for (const [key, v] of Object.entries(obj)) {
      const child = path ? `${path}.${key}` : key;
      if (props[key]) problems.push(...validateArgs(props[key], v, child));
      else if (schema.additionalProperties === false) problems.push(`"${child}" is not a field of this tool`);
    }
  }
  if (Array.isArray(value) && schema.items && typeof schema.items === "object") {
    value.forEach((v, i) => problems.push(...validateArgs(schema.items as Schema, v, `${path}[${i}]`)));
  }
  return problems;
}

function show(v: unknown): string {
  return v === undefined ? "nothing" : JSON.stringify(v);
}

/** The first expected argument a call got wrong, as a sentence. */
function firstDifference(got: unknown, want: Record<string, unknown>): string {
  const g = (got && typeof got === "object" ? got : {}) as Record<string, unknown>;
  for (const [key, v] of Object.entries(want)) {
    if (!matchesPartial(g[key], v)) return `"${key}" should be ${show(v)}, got ${show(g[key])}`;
  }
  return "the arguments differ";
}

function fits(call: ToolCall, want: ExpectedCall): boolean {
  return call.name === want.name && matchesPartial(call.args, want.args ?? {});
}

/** Why a call can never be right, whatever comes after it. Undefined for a call that can be read. */
export function brokenCall(c: ToolCall): string | undefined {
  if (c.unreadable) return `Wrote a tool call that could not be read: ${c.unreadable}`;
  if (c.args && typeof c.args === "object" && "__invalid_json" in c.args) return `Arguments for ${c.name} were not valid JSON`;
  return undefined;
}

/** Decide whether the tool calls a model made are the ones a case expects. */
export function scoreCalls(actual: ToolCall[], expect: CallExpectation, tools: ToolDef[]): Score {
  const broken = actual.map(brokenCall).find((b) => b !== undefined);
  if (broken) return { pass: false, detail: broken };
  if (expect.calls.length === 0) {
    return actual.length === 0
      ? { pass: true, detail: "Answered without a tool, as expected" }
      : { pass: false, detail: `Called ${actual[0].name} when no tool was needed` };
  }
  for (const c of actual) {
    const tool = tools.find((t) => t.name === c.name);
    if (!tool) return { pass: false, detail: `Called a tool that does not exist: ${c.name}` };
    const problems = validateArgs(tool.parameters, c.args ?? {});
    if (problems.length) return { pass: false, detail: `Arguments for ${c.name} do not fit the tool: ${problems.join("; ")}` };
  }

  // Pair each expected call with one actual call. Each actual call can be used once.
  const used = new Set<number>();
  const matchedAt: number[] = [];
  for (const want of expect.calls) {
    const at = actual.findIndex((c, i) => !used.has(i) && fits(c, want));
    if (at < 0) {
      const sameTool = actual.find((c, i) => !used.has(i) && c.name === want.name);
      return {
        pass: false,
        detail: sameTool ? `Wrong arguments for ${want.name}: ${firstDifference(sameTool.args, want.args ?? {})}` : `Did not call ${want.name}`,
      };
    }
    used.add(at);
    matchedAt.push(at);
  }
  if (expect.order === "strict" && matchedAt.some((at, i) => i > 0 && at < matchedAt[i - 1])) {
    return { pass: false, detail: "Calls were made in the wrong order" };
  }
  if (!expect.allowExtra) {
    const extra = actual.find((_, i) => !used.has(i));
    if (extra) return { pass: false, detail: `Made a call that was not needed: ${extra.name}` };
  }
  return {
    pass: true,
    detail: expect.calls.length === 1 ? `Called ${expect.calls[0].name} with the right arguments` : `Made the ${expect.calls.length} expected calls`,
  };
}
