import type { RunResult } from "@/runner";
import { answersOf, isFinished, left, summariseRecording, type RecordedRow, type Recording } from "./recording";

/** What the page needs to show a recording before the answers themselves are asked for. */
export interface RecordedView {
  id: string;
  name: string;
  description: string;
  cases: number;
  rounds: number;
  /** The days of the first and the last answer shown, as YYYY-MM-DD. */
  from: string;
  to: string;
  rows: RecordedRow[];
  unfinished: Array<{ label: string; done: number; of: number }>;
  /** Links to the public runs that made the answers. */
  sources: string[];
}

export function viewOf(recording: Recording): RecordedView {
  const { suite, rounds, models } = recording;
  const finished = models.filter((m) => isFinished(recording, m));
  const answers = finished.flatMap(answersOf);
  const days = answers.map((a) => a.at.slice(0, 10)).sort();
  const of = suite.cases.length * rounds;
  return {
    id: suite.id,
    name: suite.name,
    description: suite.description,
    cases: suite.cases.length,
    rounds,
    from: days[0] ?? "",
    to: days.at(-1) ?? "",
    rows: summariseRecording(recording),
    unfinished: models.filter((m) => !finished.includes(m)).map((m) => ({ label: m.label, done: of - left(recording, m).length, of })),
    sources: [...new Set(answers.flatMap((a) => a.source ?? []))],
  };
}

/** For example "6 open models on GitHub's free machine and 3 models on free plans". */
export function whoAnswered(rows: RecordedRow[]): string {
  const open = rows.filter((r) => r.setup).length;
  const hosted = rows.length - open;
  const some = [open > 0 && `${open} open ${open === 1 ? "model" : "models"} on GitHub's free machine`, hosted > 0 && `${hosted} ${hosted === 1 ? "model" : "models"} on free plans`];
  return some.filter(Boolean).join(" and ");
}

/** The test sets worth showing. The largest comes first, as long as it has models to compare. */
export function arrange(views: RecordedView[]): RecordedView[] {
  const comparable = (v: RecordedView) => Number(v.rows.length > 1);
  return views.filter((v) => v.rows.length > 0).sort((a, b) => comparable(b) - comparable(a) || b.cases - a.cases);
}

/** One round of the finished models, in the shape of a run. Rounds count from 1. */
export function roundOf(recording: Recording, round: number): RunResult {
  return Object.fromEntries(
    recording.models
      .filter((m) => isFinished(recording, m))
      .map((m) => [
        m.id,
        Object.fromEntries(
          recording.suite.cases.map((c) => {
            const { pass, detail, unasked, at: _at, source: _source, machine: _machine, ...answer } = m.rounds[round - 1][c.id];
            return [c.id, { ...answer, targetId: m.id, caseId: c.id, status: "done" as const, score: { pass, detail, unasked } }];
          }),
        ),
      ]),
  );
}

/** In how many rounds a model got a case right. */
export function timesRight(recording: Recording, modelId: string, caseId: string): number {
  return recording.models.find((m) => m.id === modelId)?.rounds.filter((r) => r[caseId]?.pass).length ?? 0;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** Two YYYY-MM-DD days as text, without repeating a month or year they share. */
export function dayRange(from: string, to: string): string {
  const [a, b] = [from, to].map((d) => {
    const [year, month, day] = d.split("-").map(Number);
    return { year, month: MONTHS[month - 1], day };
  });
  const end = `${b.day} ${b.month} ${b.year}`;
  if (from === to) return end;
  if (a.year !== b.year) return `${a.day} ${a.month} ${a.year} to ${end}`;
  return a.month === b.month ? `${a.day} to ${end}` : `${a.day} ${a.month} to ${end}`;
}
