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
  /** The processor it was made on, for a model that we ran ourselves. */
  machine?: string;
  pass: boolean;
  detail: string;
  /** For an order: an item changed that should have stayed as it was. */
  unasked?: boolean;
}

/** A model that we ran ourselves instead of asking a service: which file it is, and how it was started. */
export interface Setup {
  maker: string;
  licence: string;
  /** Where people can read about the file. */
  page: string;
  url: string;
  bytes: number;
  sha256: string;
  /** What the server was started with, as far as it can change the answers. */
  options: string;
  /** Whether the options let it write down thoughts before it answers. It decides itself when to do so. */
  thinks: boolean;
  /** The build of the server. */
  server: string;
}

/** A model to record. Only one that we run ourselves has a setup. */
export interface Recorded extends Target {
  setup?: Setup;
}

/** Another file, server or option gives other answers. The rest of a setup only describes the file. */
const sameAnswers = (a: Setup | undefined, b: Setup | undefined) => a?.sha256 === b?.sha256 && a?.server === b?.server && a?.options === b?.options;

export interface RecordedModel {
  id: string;
  label: string;
  /** The service that ran it. */
  via: string;
  /** The name it was asked for by. */
  model: string;
  setup?: Setup;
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
  targets: Recorded[];
  /** An earlier recording of the same test set. */
  previous?: Recording;
  /** What other jobs recorded since. */
  parts?: Recording[];
}

/** Set up a recording, keeping every earlier answer that still counts and scoring it with today's checks. */
export async function startRecording({ suite, settings, rounds, targets, previous, parts = [] }: Start): Promise<Recording> {
  const asked = Object.fromEntries(await Promise.all(suite.cases.map(async (c) => [c.id, await fingerprint(suite, c, settings)] as const)));

  const earlier = [...(previous ? [previous] : []), ...parts];

  type Model = Pick<RecordedModel, "id" | "setup">;
  const answerOf = ({ id, setup }: Model, round: number, caseId: string): Answer | undefined => {
    for (const e of earlier) {
      if (e.asked[caseId] !== asked[caseId]) continue;
      const answer = e.models.find((m) => m.id === id && sameAnswers(m.setup, setup))?.rounds[round]?.[caseId];
      if (answer) return answer;
    }
  };
  const keep = (model: Model): RecordedModel["rounds"] =>
    Array.from({ length: rounds }, (_, r) => {
      const out: Record<string, Answer> = {};
      for (const c of suite.cases) {
        const answer = answerOf(model, r, c.id);
        if (answer) out[c.id] = { ...answer, unasked: undefined, ...scoreCell(suite, c, answer) };
      }
      return out;
    });

  const updatedAt = earlier.flatMap((e) => e.updatedAt ?? []).sort().at(-1);
  const recording: Recording = { format: "evals-recording/1", suite, settings, rounds, asked, updatedAt, models: [] };
  for (const t of targets) recording.models.push({ id: t.id, label: t.label, via: t.provider.label, model: t.model, setup: t.setup, rounds: keep(t) });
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
  setup?: Setup;
  /** The processors its answers were made on. */
  machines: string[];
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
        setup: m.setup,
        machines: [...new Set(answers.flatMap((a) => a.machine ?? []))],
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
