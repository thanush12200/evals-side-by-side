import { sha256 } from "@/core/hash";
import type { Settings } from "@/core/types";
import { scoreCell, turnsFor, type Cell, type Target } from "@/runner";
import type { TargetSummary } from "@/runner/summary";
import { median, wilson } from "@/stats";
import { askedOf } from "@/suites/orders";
import type { Case, Suite } from "@/suites/types";

/** One kept answer, with all that is needed to score it again. */
export interface Answer extends Pick<Cell, "answeredBy" | "output" | "toolCalls" | "stop" | "outOfTurns" | "cutOff" | "steps" | "firstTokenMs" | "totalMs" | "usage"> {
  at: string;
  /** Link to the public run that made this answer. */
  source?: string;
  pass: boolean;
  detail: string;
  /** For an order: the basket changed in a way the customer did not ask for. */
  unasked?: boolean;
}

export interface RecordedModel {
  id: string;
  label: string;
  /** The service that ran it. */
  via: string;
  /** The name it was asked for by. */
  model: string;
  /** For each round, case id to answer. */
  rounds: Array<Record<string, Answer>>;
}

/** Real models on one test set, every case asked once per round. */
export interface Recording {
  format: "evals-recording/1";
  suite: Suite;
  settings: Settings;
  rounds: number;
  /** Case id to a fingerprint of everything a model is shown. When it changes, the old answers no longer count. */
  asked: Record<string, string>;
  updatedAt?: string;
  models: RecordedModel[];
}

function fingerprint(suite: Suite, c: Case, settings: Settings): Promise<string> {
  // The check is left out on purpose: changing it needs a new score, not a new answer.
  const turns = c.kind === "agent" ? { mocks: c.mocks, maxSteps: c.maxSteps } : c.kind === "order" ? { maxSteps: turnsFor(c) } : {};
  // So is `readOnly`, which only the check looks at.
  const tools = suite.tools?.map(({ readOnly: _readOnly, ...shown }) => shown);
  return sha256({ kind: c.kind, system: suite.system, tools, input: askedOf(c), ...turns, settings });
}

export function left(recording: Recording, model: RecordedModel): Array<{ round: number; case: Case }> {
  return Array.from({ length: recording.rounds }, (_, r) =>
    recording.suite.cases.filter((c) => !model.rounds[r]?.[c.id]).map((c) => ({ round: r + 1, case: c })),
  ).flat();
}

export function isFinished(recording: Recording, model: RecordedModel): boolean {
  return left(recording, model).length === 0;
}

interface Start {
  suite: Suite;
  settings: Settings;
  rounds: number;
  targets: Target[];
  /** An earlier recording of the same test set. */
  previous?: Recording;
}

/** Set up a recording, keeping every earlier answer that still counts and scoring it with today's checks. */
export async function startRecording({ suite, settings, rounds, targets, previous }: Start): Promise<Recording> {
  const asked = Object.fromEntries(await Promise.all(suite.cases.map(async (c) => [c.id, await fingerprint(suite, c, settings)] as const)));

  const keep = (model: RecordedModel | undefined): RecordedModel["rounds"] =>
    Array.from({ length: rounds }, (_, r) => {
      const out: Record<string, Answer> = {};
      for (const c of suite.cases) {
        const answer = model?.rounds[r]?.[c.id];
        if (answer && previous?.asked[c.id] === asked[c.id]) out[c.id] = { ...answer, unasked: undefined, ...scoreCell(suite, c, answer) };
      }
      return out;
    });

  const recording: Recording = { format: "evals-recording/1", suite, settings, rounds, asked, updatedAt: previous?.updatedAt, models: [] };
  for (const t of targets) {
    const before = previous?.models.find((m) => m.id === t.id);
    recording.models.push({
      id: t.id,
      label: t.label,
      via: t.provider.label,
      model: t.model,
      rounds: keep(before),
    });
  }
  // A finished model keeps its place after it leaves the list. Half a result says nothing, so that one goes.
  for (const m of previous?.models ?? []) {
    if (targets.some((t) => t.id === m.id)) continue;
    const model = { ...m, rounds: keep(m) };
    if (isFinished(recording, model)) recording.models.push(model);
  }
  return recording;
}

export interface RecordedRow extends TargetSummary {
  /** Share of all answers that were right, over every round. */
  average: number;
  via: string;
  model: string;
  /** Models the service named other than the one it was asked for, with how many answers came from each, of all that name one. */
  answeredBy: Array<{ name: string; answers: number; of: number }>;
}

/** Every answer of a model, over all rounds. */
export function answersOf(model: RecordedModel): Answer[] {
  return model.rounds.flatMap((r) => Object.values(r));
}

/** The finished models, scored on how often they were right in every round. */
export function summariseRecording(recording: Recording): RecordedRow[] {
  const { cases } = recording.suite;
  return recording.models
    .filter((m) => isFinished(recording, m))
    .map((m) => {
      const byCase = Object.fromEntries(cases.map((c) => [c.id, m.rounds.every((r) => r[c.id].pass)]));
      const passes = Object.values(byCase).filter(Boolean).length;
      const [low, high] = wilson(passes, cases.length);
      const answers = answersOf(m);
      const named = answers.flatMap((a) => a.answeredBy ?? []);
      const times = (key: "firstTokenMs" | "totalMs") => median(answers.map((a) => a[key]).filter((x): x is number => x !== undefined));
      return {
        targetId: m.id,
        label: m.label,
        via: m.via,
        model: m.model,
        answeredBy: [...new Set(named)].filter((name) => name !== m.model).map((name) => ({ name, answers: named.filter((n) => n === name).length, of: named.length })),
        scored: cases.length,
        passes,
        rate: passes / cases.length,
        average: answers.filter((a) => a.pass).length / answers.length,
        low,
        high,
        errors: 0,
        pending: 0,
        cutOff: answers.filter((a) => a.cutOff).length,
        medianFirstTokenMs: times("firstTokenMs"),
        medianTotalMs: times("totalMs"),
        cost: undefined,
        inputTokens: answers.reduce((n, a) => n + (a.usage?.inputTokens ?? 0), 0),
        outputTokens: answers.reduce((n, a) => n + (a.usage?.outputTokens ?? 0), 0),
        byCase,
      };
    });
}
