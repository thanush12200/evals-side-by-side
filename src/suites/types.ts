import type { ToolDef } from "@/core/types";

/** How a text answer is checked. */
export type Check =
  | { type: "exact"; value: string; ignoreCase?: boolean }
  /** Whole words by default, so "43" is not found inside "143". Set partial to match inside words. */
  | { type: "contains"; value: string; ignoreCase?: boolean; partial?: boolean }
  | { type: "any_of"; values: string[]; ignoreCase?: boolean; partial?: boolean }
  /** `means` says in words what the pattern looks for. It completes "an answer that …" and is shown in place of the pattern. */
  | { type: "regex"; pattern: string; flags?: string; means?: string }
  /** The answer must be JSON, and every key given here must match. */
  | { type: "json"; value: Record<string, unknown> | unknown[] };

export interface TextCase {
  kind: "text";
  id: string;
  input: string;
  check: Check;
  /** One answer that passes the check. Used by the scripted demo models and to test the case itself. */
  sample: string;
  note?: string;
}

/** A tool call a case expects. Arguments are partial: only the fields given are checked. */
export interface ExpectedCall {
  name: string;
  /** Arguments that must have exactly this value. */
  args?: Record<string, unknown>;
  /** Arguments whose wording can vary, such as the text of a message, each with a check of its own. */
  check?: Record<string, Check>;
}

export interface CallExpectation {
  /** An empty list means the right behaviour is to call no tool. */
  calls: ExpectedCall[];
  /** "any" (the default) accepts the calls in any order. "strict" needs them in the order given. */
  order?: "any" | "strict";
  /** Allow calls beyond the expected ones: all of them, or only "reads", which are calls to tools marked readOnly. */
  allowExtra?: boolean | "reads";
}

/** One turn: does the model pick the right tool with the right arguments? */
export interface ToolCase {
  kind: "tool";
  id: string;
  input: string;
  /** `final` checks the text of the answer as well. Use it when no tool should be called, so an empty or useless reply does not pass. */
  expect: CallExpectation & { final?: Check };
  sample: string;
  note?: string;
}

/** A canned result for a tool. The first mock whose name and arguments match a call answers it. */
export interface ToolMock {
  name: string;
  args?: Record<string, unknown>;
  result: string;
}

/** Several turns: the model calls tools, gets mocked results back, and must finish with an answer. */
export interface AgentCase {
  kind: "agent";
  id: string;
  input: string;
  mocks: ToolMock[];
  expect: CallExpectation & { final?: Check };
  /** The most turns the model gets. Defaults to 8. */
  maxSteps?: number;
  /** A final answer that passes. Used by the scripted demo models. */
  sample: string;
  note?: string;
}

/** An item of a basket and how many of it. */
export interface Line {
  item_id: string;
  quantity: number;
}

/** A message from a customer: does the basket end up as it should? The model sets it with the tool `set_basket`. */
export interface OrderCase {
  kind: "order";
  id: string;
  /** What the customer wrote. */
  input: string;
  /** What is in the basket before. Left out means it is empty. */
  basket?: Line[];
  /** The whole basket afterwards. `final` checks what the customer is told as well. */
  expect: { basket: Line[]; final?: Check };
  sample: string;
  note?: string;
}

export type Case = TextCase | ToolCase | AgentCase | OrderCase;

export interface Suite {
  id: string;
  name: string;
  description: string;
  language?: string;
  system?: string;
  tools?: ToolDef[];
  cases: Case[];
}
