import { sha256 } from "@/core/hash";
import type { Settings } from "@/core/types";
import { turnsFor, type Cell, type RunResult, type Target } from "@/runner";
import type { TargetSummary } from "@/runner/summary";
import { askedOf } from "@/suites/orders";
import type { Suite } from "@/suites/types";

/** What the result views need to know about a model. A saved run has this and no key. */
export interface ModelView {
  id: string;
  label: string;
  provider: string;
  model: string;
  settings: Settings;
}

/** A finished run as plain data. This is what is downloaded, kept in history and shown in the gallery. */
export interface RunRecord {
  format: "evals-run/2";
  savedAt: string;
  appVersion: string;
  /** SHA-256 of the test set, so two runs can be shown to have used the same cases. */
  suiteFingerprint: string;
  suite: Suite;
  models: ModelView[];
  summary: Array<Omit<TargetSummary, "byCase">>;
  cells: Cell[];
}

export const APP_VERSION = process.env.NEXT_PUBLIC_VERSION ?? "dev";

export function viewOf(t: Target, fallback: Settings): ModelView {
  return { id: t.id, label: t.label, provider: t.provider.id, model: t.model, settings: t.settings ?? fallback };
}

export async function toRecord(suite: Suite, models: ModelView[], result: RunResult, summary: TargetSummary[]): Promise<RunRecord> {
  return {
    format: "evals-run/2",
    savedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    suiteFingerprint: await sha256(suite),
    suite,
    models,
    summary: summary.map(({ byCase: _byCase, ...rest }) => rest),
    cells: models.flatMap((m) => suite.cases.map((c) => result[m.id]?.[c.id]).filter((c): c is Cell => Boolean(c))),
  };
}

export function resultOf(record: RunRecord): RunResult {
  const out: RunResult = {};
  for (const cell of record.cells) (out[cell.targetId] ??= {})[cell.caseId] = cell;
  return out;
}

const HISTORY_KEY = "evals.history";
const HISTORY_MAX = 10;

export function loadHistory(): RunRecord[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_KEY);
    const list = raw ? (JSON.parse(raw) as RunRecord[]) : [];
    return Array.isArray(list) ? list.filter((r) => r?.format === "evals-run/2") : [];
  } catch {
    return [];
  }
}

/** Keep the newest runs in this browser. Returns the list as saved. */
export function saveToHistory(record: RunRecord): RunRecord[] {
  const list = [record, ...loadHistory()].slice(0, HISTORY_MAX);
  try {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch {
    // Storage is full or switched off. The run is still on screen and can be downloaded.
  }
  return list;
}

function csvCell(v: unknown): string {
  const s = v === undefined || v === null ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(suite: Suite, models: ModelView[], result: RunResult): string {
  const rows = [["case", "input", "model", "effort", "status", "pass", "cut_off", "unasked", "reason", "tool_calls", "answer", "turns", "first_word_ms", "total_ms", "input_tokens", "output_tokens", "cost_usd"]];
  for (const c of suite.cases) {
    for (const m of models) {
      const cell = result[m.id]?.[c.id];
      if (!cell) continue;
      rows.push([
        c.id,
        askedOf(c),
        m.label,
        m.settings.effort ?? "",
        cell.status,
        cell.score ? String(cell.score.pass) : "",
        cell.cutOff ? "true" : "",
        cell.score?.unasked ? "true" : "",
        cell.score?.detail ?? cell.error ?? "",
        cell.toolCalls.map((t) => `${t.name}(${JSON.stringify(t.args ?? {})})`).join(" | "),
        cell.output,
        cell.steps === undefined ? "" : String(cell.steps),
        cell.firstTokenMs === undefined ? "" : String(Math.round(cell.firstTokenMs)),
        cell.totalMs === undefined ? "" : String(Math.round(cell.totalMs)),
        cell.usage ? String(cell.usage.inputTokens) : "",
        cell.usage ? String(cell.usage.outputTokens) : "",
        cell.cost === undefined ? "" : String(cell.cost),
      ]);
    }
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n");
}

export function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** A rough lower bound on what a run will cost, for the check before spending. */
export function estimateCost(suite: Suite, targets: Target[]): { calls: number; atLeast: boolean; usd: number | undefined; unknownPrice: string[] } {
  const paid = targets.filter((t) => t.provider.needsKey);
  const inputTokens = suite.cases.reduce((n, c) => n + Math.ceil(((suite.system?.length ?? 0) + askedOf(c).length) / 4) + 8, 0);
  // Short answers are assumed. Models that reason before answering use many more output tokens.
  const outputTokens = suite.cases.length * 40;
  let usd = 0;
  const unknownPrice: string[] = [];
  for (const t of paid) {
    if (!t.price) unknownPrice.push(t.label);
    else usd += (inputTokens * t.price.input + outputTokens * t.price.output) / 1_000_000;
  }
  // A case with several turns takes a call for each.
  const atLeast = suite.cases.some((c) => turnsFor(c) > 1);
  return { calls: paid.length * suite.cases.length, atLeast, usd: paid.length === unknownPrice.length ? undefined : usd, unknownPrice };
}
