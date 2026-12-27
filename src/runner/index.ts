import { costOf, DEFAULT_SETTINGS, type Msg, type Price, type Provider, type Settings, type StopReason, type ToolCall, type Usage } from "@/core/types";
import { ProviderError } from "@/providers/sse";
import { matchesPartial, scoreText, type Score } from "@/scorers";
import { scoreBasket } from "@/scorers/basket";
import { brokenCall, scoreCalls } from "@/scorers/tools";
import { askedOf, BASKET_SET, SET_BASKET } from "@/suites/orders";
import type { AgentCase, Case, OrderCase, Suite } from "@/suites/types";

/** One model being tested. */
export interface Target {
  /** Unique within a run, for example "anthropic/claude-opus-5-5". */
  id: string;
  provider: Provider;
  model: string;
  label: string;
  key?: string;
  price?: Price;
  /** Left out means the shared defaults. */
  settings?: Settings;
}

export type CellStatus = "waiting" | "running" | "done" | "error" | "stopped";

/** The result of one model on one case. */
export interface Cell {
  targetId: string;
  caseId: string;
  status: CellStatus;
  output: string;
  toolCalls: ToolCall[];
  score?: Score;
  error?: string;
  /** Milliseconds until the first piece of the answer arrived. */
  firstTokenMs?: number;
  totalMs?: number;
  usage?: Usage;
  cost?: number;
  /** The answer stopped at the token limit. */
  cutOff?: boolean;
  /** How many times the call was made, counting retries. */
  attempts?: number;
  /** How many turns the model took. */
  steps?: number;
  /** Why the last turn ended. */
  stop?: StopReason;
  /** The model was still calling tools when its turns ran out. */
  outOfTurns?: boolean;
  /** The name the service gave for the model that answered. */
  answeredBy?: string;
}

export interface RunOptions {
  suite: Suite;
  targets: Target[];
  /** How many cases to run at once for each model. */
  perTarget?: number;
  signal?: AbortSignal;
  onCell?: (cell: Cell) => void;
  /** Injected in tests. */
  now?: () => number;
  /** An earlier result to build on. Cells not chosen by `only` are kept as they are. */
  previous?: RunResult;
  /** Run only the cells this returns true for. Used to retry the cases that failed to run. */
  only?: (targetId: string, caseId: string) => boolean;
  /** Waits between retries. Injected in tests. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
}

const MAX_ATTEMPTS = 4;

function retryable(err: unknown): boolean {
  if (err instanceof ProviderError) return err.status === 429 ? !err.daily : err.status !== undefined && err.status >= 500;
  // A dropped connection surfaces as a TypeError from fetch.
  return err instanceof TypeError;
}

export function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException("Stopped", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export type RunResult = Record<string, Record<string, Cell>>;

function emptyCell(targetId: string, caseId: string): Cell {
  return { targetId, caseId, status: "waiting", output: "", toolCalls: [] };
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException ? err.name === "AbortError" : err instanceof Error && err.name === "AbortError";
}

const DEFAULT_MAX_STEPS = 8;

/**
 * The most turns a model gets for a case. Most models set a basket without a word, so one whose words count
 * as well is given the result of its call and can still say something.
 */
export function turnsFor(c: Case): number {
  if (c.kind === "agent") return c.maxSteps ?? DEFAULT_MAX_STEPS;
  return c.kind === "order" && c.expect.final ? 2 : 1;
}

/** The canned result for a tool call, or a message telling the model there is none. */
function resultOf(c: AgentCase | OrderCase, call: ToolCall): string {
  if (c.kind === "order" && call.name === SET_BASKET.name) return BASKET_SET;
  const hit = c.kind === "agent" ? c.mocks.find((m) => m.name === call.name && matchesPartial(call.args, m.args ?? {})) : undefined;
  return hit ? hit.result : JSON.stringify({ error: "No result is available for this tool with these arguments." });
}

/** Score an answer. All it needs is kept with the answer, so a kept answer can be scored again after a check changes. */
export function scoreCell(suite: Suite, c: Case, cell: Pick<Cell, "output" | "toolCalls" | "stop" | "outOfTurns" | "cutOff">): Score {
  if (cell.stop === "refusal") return { pass: false, detail: "The model declined to answer" };
  const tools = suite.tools ?? [];
  let score: Score;
  if (c.kind === "text") {
    score = scoreText(cell.output, c.check);
  } else if (c.kind === "tool" || c.kind === "order") {
    score = c.kind === "order" ? scoreBasket(cell.toolCalls, c, tools) : scoreCalls(cell.toolCalls, c.expect, tools);
    if (score.pass && c.expect.final) {
      const final = scoreText(cell.output, c.expect.final);
      score = final.pass ? { pass: true, detail: `${score.detail}, and the answer passes` } : { pass: false, detail: `${score.detail}, but the answer was not right: ${final.detail}` };
    }
  } else if (cell.outOfTurns) {
    return { pass: false, detail: `Did not finish within ${turnsFor(c)} turns` };
  } else {
    const path = scoreCalls(cell.toolCalls, c.expect, tools);
    if (!path.pass || !c.expect.final) {
      score = path;
    } else {
      const final = scoreText(cell.output, c.expect.final);
      score = final.pass
        ? { pass: true, detail: `${path.detail} and gave a passing final answer` }
        : { pass: false, detail: `The calls were right, but the final answer was not: ${final.detail}` };
    }
  }
  // A cut-off answer is kept as a fail, but with its real cause, so it is not mistaken for a wrong answer.
  return !score.pass && cell.cutOff ? { ...score, detail: "Cut off at the token limit before a passing answer" } : score;
}

async function runCase(suite: Suite, c: Case, target: Target, opts: RunOptions, cell: Cell): Promise<void> {
  const now = opts.now ?? (() => performance.now());
  const sleep = opts.sleep ?? defaultSleep;
  const signal = opts.signal ?? new AbortController().signal;
  const settings = target.settings ?? DEFAULT_SETTINGS;
  const messages: Msg[] = [];
  if (suite.system) messages.push({ role: "system", content: suite.system });
  messages.push({ role: "user", content: askedOf(c) });
  const maxSteps = turnsFor(c);

  cell.status = "running";
  opts.onCell?.({ ...cell });
  const began = now();
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  let sawUsage = false;

  try {
    for (let step = 1; step <= maxSteps; step++) {
      cell.steps = step;
      // Each turn starts with empty text. The final turn's text is the answer.
      const before = cell.output;
      cell.output = "";
      let thoughts = "";
      const turnCalls: typeof cell.toolCalls = [];

      for (let attempt = 1; ; attempt++) {
        cell.attempts = (cell.attempts ?? 0) + 1;
        thoughts = "";
        const started = now();
        const firstBefore = cell.firstTokenMs;
        try {
          const request = {
            model: target.model,
            messages,
            tools: suite.tools,
            maxTokens: settings.maxTokens,
            temperature: settings.temperature,
            effort: settings.effort,
          };
          for await (const ev of target.provider.chat(request, target.key, signal)) {
            if (ev.type === "text" || ev.type === "tool_start" || ev.type === "tool_call") cell.firstTokenMs ??= now() - started;
            if (ev.type === "text") {
              cell.output += ev.text;
              opts.onCell?.({ ...cell });
            } else if (ev.type === "thoughts") {
              thoughts += ev.text;
            } else if (ev.type === "tool_call") {
              turnCalls.push(ev.call);
            } else if (ev.type === "usage") {
              usage.inputTokens += ev.usage.inputTokens;
              usage.outputTokens += ev.usage.outputTokens;
              sawUsage = true;
            } else if (ev.type === "done") {
              cell.stop = ev.stop;
              // Of several turns, one answered by another model is the one worth knowing about.
              if (ev.model && (cell.answeredBy === undefined || cell.answeredBy === target.model)) cell.answeredBy = ev.model;
            }
          }
          break;
        } catch (err) {
          // Retrying after part of an answer arrived would mix two answers, so only a clean failure is retried.
          const clean = cell.output === "" && turnCalls.length === 0;
          if (attempt < MAX_ATTEMPTS && clean && retryable(err) && !signal.aborted) {
            const asked = err instanceof ProviderError ? err.retryAfterMs : undefined;
            cell.firstTokenMs = firstBefore;
            await sleep(asked ?? Math.min(8000, 1000 * 2 ** (attempt - 1)), signal);
            continue;
          }
          cell.output = cell.output || before;
          throw err;
        }
      }

      cell.toolCalls.push(...turnCalls);
      if (cell.stop === "length") cell.cutOff = true;
      // Whoever ordered reads every turn, so no words of an earlier one are lost.
      if (c.kind === "order" && before) cell.output = [before, cell.output].filter(Boolean).join("\n\n");
      const more = (c.kind === "agent" || c.kind === "order") && turnCalls.length > 0 && !turnCalls.some(brokenCall) && cell.stop !== "refusal" && cell.stop !== "length";
      if (!more) break;
      if (step === maxSteps) {
        if (c.kind === "agent") cell.outOfTurns = true;
        break;
      }
      // Hand the model its own calls and the mocked results, then let it continue.
      messages.push({ role: "assistant", content: cell.output, ...(thoughts && { thoughts }), toolCalls: turnCalls });
      for (const call of turnCalls) {
        messages.push({ role: "tool", content: resultOf(c, call), toolCallId: call.id });
      }
      opts.onCell?.({ ...cell });
    }
    cell.totalMs = now() - began;
    if (sawUsage) cell.usage = usage;
    cell.cost = costOf(cell.usage, target.price);
    cell.score = scoreCell(suite, c, cell);
    cell.status = "done";
  } catch (err) {
    cell.totalMs = now() - began;
    if (isAbort(err) || signal.aborted) {
      cell.status = "stopped";
    } else {
      // A failed call is reported as an error, never as a wrong answer, so it cannot drag a score down.
      cell.status = "error";
      cell.error = err instanceof Error ? err.message : String(err);
    }
  }
  opts.onCell?.({ ...cell });
}

/** Run every case against every model. Models run side by side; each runs `perTarget` cases at a time. */
export async function runSuite(opts: RunOptions): Promise<RunResult> {
  const result: RunResult = {};
  for (const t of opts.targets) {
    result[t.id] = {};
    for (const c of opts.suite.cases) {
      const kept = opts.previous?.[t.id]?.[c.id];
      const rerun = !opts.only || opts.only(t.id, c.id);
      result[t.id][c.id] = kept && !rerun ? kept : emptyCell(t.id, c.id);
      opts.onCell?.({ ...result[t.id][c.id] });
    }
  }
  const perTarget = Math.max(1, opts.perTarget ?? 3);
  await Promise.all(
    opts.targets.map(async (t) => {
      const queue = opts.suite.cases.filter((c) => result[t.id][c.id].status === "waiting");
      const worker = async () => {
        for (;;) {
          const c = queue.shift();
          if (!c) return;
          const cell = result[t.id][c.id];
          if (opts.signal?.aborted) {
            cell.status = "stopped";
            opts.onCell?.({ ...cell });
            continue;
          }
          await runCase(opts.suite, c, t, opts, cell);
        }
      };
      await Promise.all(Array.from({ length: Math.min(perTarget, queue.length) }, worker));
    }),
  );
  return result;
}
