import type { ToolDef } from "@/core/types";
import { SET_BASKET } from "./orders";
import type { CallExpectation, Case, Check, Line, Suite, ToolMock } from "./types";

export class SuiteError extends Error {}

const CHECK_TYPES = new Set(["exact", "contains", "any_of", "regex", "json"]);

function asCheck(raw: unknown, where: string): Check {
  if (!raw || typeof raw !== "object") throw new SuiteError(`${where}: "check" is missing.`);
  const c = raw as Record<string, unknown>;
  if (typeof c.type !== "string" || !CHECK_TYPES.has(c.type)) {
    throw new SuiteError(`${where}: check type must be one of exact, contains, any_of, regex, json.`);
  }
  if ((c.type === "exact" || c.type === "contains") && typeof c.value !== "string") {
    throw new SuiteError(`${where}: a ${c.type} check needs a text "value".`);
  }
  if (c.type === "any_of" && !(Array.isArray(c.values) && c.values.every((v) => typeof v === "string"))) {
    throw new SuiteError(`${where}: an any_of check needs a list of text "values".`);
  }
  if (c.type === "regex") {
    if (typeof c.pattern !== "string") throw new SuiteError(`${where}: a regex check needs a "pattern".`);
    try {
      new RegExp(c.pattern, typeof c.flags === "string" ? c.flags : "i");
    } catch {
      throw new SuiteError(`${where}: the pattern is not a valid regular expression.`);
    }
    if (c.means !== undefined && typeof c.means !== "string") throw new SuiteError(`${where}: "means" must be text.`);
  }
  if (c.type === "json" && (c.value === null || typeof c.value !== "object")) {
    throw new SuiteError(`${where}: a json check needs an object or list "value".`);
  }
  return c as unknown as Check;
}

function asTools(raw: unknown): ToolDef[] {
  if (!Array.isArray(raw) || raw.length === 0) throw new SuiteError('"tools" must be a non-empty list.');
  return raw.map((rt, i) => {
    const t = (rt ?? {}) as Record<string, unknown>;
    if (typeof t.name !== "string" || !t.name) throw new SuiteError(`Tool ${i + 1}: "name" is missing.`);
    if (!t.parameters || typeof t.parameters !== "object") throw new SuiteError(`Tool "${t.name}": "parameters" must be a JSON Schema object.`);
    return {
      name: t.name,
      description: typeof t.description === "string" ? t.description : "",
      parameters: t.parameters as Record<string, unknown>,
      readOnly: t.readOnly === true ? true : undefined,
    };
  });
}

function asArgChecks(raw: unknown, where: string, tool: ToolDef): Record<string, Check> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SuiteError(`${where}: "check" for ${tool.name} must be an object with one check per argument.`);
  const known = Object.keys((tool.parameters.properties ?? {}) as object);
  return Object.fromEntries(
    Object.entries(raw).map(([key, check]) => {
      if (!known.includes(key)) throw new SuiteError(`${where}: "${key}" is not an argument of ${tool.name}.`);
      return [key, asCheck(check, `${where} (${tool.name}, ${key})`)];
    }),
  );
}

function asExpectation(raw: unknown, where: string, tools: ToolDef[]): CallExpectation & { final?: Check } {
  if (!raw || typeof raw !== "object") throw new SuiteError(`${where}: "expect" is missing.`);
  const e = raw as Record<string, unknown>;
  if (!Array.isArray(e.calls)) throw new SuiteError(`${where}: "expect.calls" must be a list. Use an empty list when no tool should be called.`);
  const calls = e.calls.map((rc) => {
    const c = (rc ?? {}) as Record<string, unknown>;
    if (typeof c.name !== "string") throw new SuiteError(`${where}: each expected call needs a "name".`);
    const tool = tools.find((t) => t.name === c.name);
    if (!tool) throw new SuiteError(`${where}: expects a call to "${c.name}", which is not in "tools".`);
    if (c.args !== undefined && (c.args === null || typeof c.args !== "object" || Array.isArray(c.args))) {
      throw new SuiteError(`${where}: "args" for ${c.name} must be an object.`);
    }
    return { name: c.name, args: c.args as Record<string, unknown> | undefined, check: c.check === undefined ? undefined : asArgChecks(c.check, where, tool) };
  });
  if (e.allowExtra !== undefined && typeof e.allowExtra !== "boolean" && e.allowExtra !== "reads") throw new SuiteError(`${where}: "allowExtra" must be true, false or "reads".`);
  if (e.allowExtra === "reads" && !tools.some((t) => t.readOnly)) throw new SuiteError(`${where}: "allowExtra": "reads" needs a tool marked "readOnly": true.`);
  if (e.order !== undefined && e.order !== "any" && e.order !== "strict") throw new SuiteError(`${where}: "order" must be any or strict.`);
  return {
    calls,
    order: e.order as "any" | "strict" | undefined,
    allowExtra: e.allowExtra || undefined,
    final: e.final === undefined ? undefined : asCheck(e.final, `${where} (final)`),
  };
}

function asMocks(raw: unknown, where: string, tools: ToolDef[]): ToolMock[] {
  if (!Array.isArray(raw)) throw new SuiteError(`${where}: an agent case needs a "mocks" list of tool results.`);
  return raw.map((rm) => {
    const m = (rm ?? {}) as Record<string, unknown>;
    if (typeof m.name !== "string" || !tools.some((t) => t.name === m.name)) throw new SuiteError(`${where}: a mock names a tool that is not in "tools".`);
    if (typeof m.result !== "string") throw new SuiteError(`${where}: the mock for ${m.name} needs a text "result".`);
    return { name: m.name, args: m.args as Record<string, unknown> | undefined, result: m.result };
  });
}

function asLines(raw: unknown, where: string, field: string): Line[] {
  if (!Array.isArray(raw)) throw new SuiteError(`${where}: "${field}" must be a list. Use an empty list for an empty basket.`);
  return raw.map((r) => {
    const { item_id, quantity } = (r ?? {}) as Record<string, unknown>;
    if (typeof item_id !== "string" || !item_id || !Number.isInteger(quantity) || (quantity as number) < 1) {
      throw new SuiteError(`${where}: each item in "${field}" needs an "item_id" and a whole "quantity" above 0.`);
    }
    return { item_id, quantity: quantity as number };
  });
}

/** Read a test set from JSON text. Throws SuiteError with a message that names the broken case. */
export function parseSuiteJson(text: string): Suite {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SuiteError("This is not valid JSON.");
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new SuiteError("The test set must be a JSON object.");
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.cases) || o.cases.length === 0) throw new SuiteError('The test set needs a non-empty "cases" list.');
  const kinds = new Set(o.cases.map((c) => (c as { kind?: string } | null)?.kind));
  if ((kinds.has("tool") || kinds.has("agent")) && o.tools === undefined) throw new SuiteError('A test set with tool or agent cases needs a "tools" list.');
  let tools = o.tools === undefined ? undefined : asTools(o.tools);
  if (kinds.has("order")) {
    const others = (tools ?? []).filter((t) => JSON.stringify(t) !== JSON.stringify(SET_BASKET));
    if (others.some((t) => t.name === SET_BASKET.name)) throw new SuiteError('The tool "set_basket" comes with order cases. Leave it out of "tools".');
    tools = [...others, SET_BASKET];
  }
  const seen = new Set<string>();
  const cases: Case[] = o.cases.map((rc, i) => {
    const where = `Case ${i + 1}`;
    if (!rc || typeof rc !== "object") throw new SuiteError(`${where}: must be an object.`);
    const c = rc as Record<string, unknown>;
    if (typeof c.input !== "string" || !c.input.trim()) throw new SuiteError(`${where}: "input" is missing.`);
    const id = typeof c.id === "string" && c.id ? c.id : `case-${i + 1}`;
    if (seen.has(id)) throw new SuiteError(`${where}: the id "${id}" is used twice.`);
    seen.add(id);
    const common = { id, input: c.input, sample: typeof c.sample === "string" ? c.sample : "", note: typeof c.note === "string" ? c.note : undefined };
    const kind = c.kind ?? "text";
    if (kind === "text") return { kind: "text", ...common, check: asCheck(c.check, where) };
    if (kind === "tool") return { kind: "tool", ...common, expect: asExpectation(c.expect, where, tools ?? []) };
    if (kind === "agent") {
      const mocks = asMocks(c.mocks, where, tools ?? []);
      const maxSteps = typeof c.maxSteps === "number" && c.maxSteps >= 1 ? Math.min(20, Math.floor(c.maxSteps)) : undefined;
      return { kind: "agent", ...common, mocks, expect: asExpectation(c.expect, where, tools ?? []), maxSteps };
    }
    if (kind === "order") {
      if (!c.expect || typeof c.expect !== "object") throw new SuiteError(`${where}: "expect" is missing.`);
      const e = c.expect as Record<string, unknown>;
      return {
        kind: "order",
        ...common,
        basket: c.basket === undefined ? undefined : asLines(c.basket, where, "basket"),
        expect: { basket: asLines(e.basket, where, "expect.basket"), final: e.final === undefined ? undefined : asCheck(e.final, `${where} (final)`) },
      };
    }
    throw new SuiteError(`${where}: "kind" must be text, tool, agent or order.`);
  });
  return {
    id: typeof o.id === "string" && o.id ? o.id : "custom",
    name: typeof o.name === "string" && o.name ? o.name : "My test set",
    description: typeof o.description === "string" ? o.description : "",
    language: typeof o.language === "string" ? o.language : undefined,
    system: typeof o.system === "string" ? o.system : undefined,
    tools,
    cases,
  };
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      out.push(cur);
      cur = "";
    } else cur += ch;
  }
  out.push(cur);
  return out;
}

/**
 * Read a test set from CSV with a header row. Needs an "input" column and an "expected" column.
 * An optional "check" column picks exact (the default), contains or regex.
 */
export function parseSuiteCsv(text: string): Suite {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) throw new SuiteError("The CSV needs a header row and at least one case.");
  const header = splitCsvLine(lines[0]).map((h) => h.trim().toLowerCase());
  const iInput = header.indexOf("input");
  const iExpected = header.indexOf("expected");
  const iCheck = header.indexOf("check");
  if (iInput < 0 || iExpected < 0) throw new SuiteError('The CSV needs "input" and "expected" columns.');
  const cases: Case[] = lines.slice(1).map((line, i) => {
    const cells = splitCsvLine(line);
    const input = (cells[iInput] ?? "").trim();
    const expected = (cells[iExpected] ?? "").trim();
    if (!input || !expected) throw new SuiteError(`Row ${i + 2}: "input" and "expected" must both be filled.`);
    const kind = (iCheck >= 0 ? cells[iCheck] ?? "" : "").trim().toLowerCase() || "exact";
    const check: Check =
      kind === "contains"
        ? { type: "contains", value: expected }
        : kind === "regex"
          ? { type: "regex", pattern: expected }
          : { type: "exact", value: expected };
    if (!["exact", "contains", "regex"].includes(kind)) {
      throw new SuiteError(`Row ${i + 2}: check must be exact, contains or regex.`);
    }
    return { kind: "text", id: `row-${i + 2}`, input, check: asCheck(check, `Row ${i + 2}`), sample: kind === "regex" ? "" : expected };
  });
  return { id: "custom", name: "My test set", description: "", cases };
}
