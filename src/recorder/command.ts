import { readdirSync } from "node:fs";
import path from "node:path";
import type { Settings } from "@/core/types";
import type { Suite } from "@/suites/types";
import { readRecording, writeRecording } from "./files";
import { record, type Clock, type ReportRow } from "./index";
import type { Allowance } from "./models";
import { answersOf, left, startRecording, type Recorded, type RecordedModel, type Recording } from "./recording";

export type { Allowance } from "./models";

/** The same for every model. The free plan on Groq allows 8,000 tokens a minute, so the limit has to stay well under that. */
const SETTINGS: Settings = { maxTokens: 4096 };
const ROUNDS = 3;

interface Place {
  /** Where the recordings of the site are. */
  dir: string;
  suites: Suite[];
}

interface Work {
  /** Where to write, when the recordings of the site are to stay as they are. */
  out?: string;
  clock: Clock;
  signal?: AbortSignal;
  source?: string;
}

/** `ok` is false when answers are missing and none came. */
export interface Result {
  ok: boolean;
  report: string;
}

const table = (rows: ReportRow[]) =>
  [
    "| Model | Answers added | Still missing | |",
    "|---|---|---|---|",
    ...rows.map((r) => `| ${r.model} | ${r.added} | ${r.left} | ${r.left === 0 ? "finished" : (r.stopped ?? "not finished")} |`),
  ].join("\n");

const ok = (rows: ReportRow[]) => rows.every((r) => r.left === 0) || rows.some((r) => r.added > 0);

const saved = (dir: string, suite: Suite) => readRecording(path.join(dir, `${suite.id}.json`));
const start = (suite: Suite, targets: Recorded[], previous: Recording | undefined, parts?: Recording[]) =>
  startRecording({ suite, settings: SETTINGS, rounds: ROUNDS, targets, previous, parts });

interface Options extends Place, Work {
  /** Holds the keys, each under the name of its secret. */
  env: Record<string, string | undefined>;
  allowances: Allowance[];
  /** Models that are asked in another way. What they have is kept. */
  others?: Recorded[];
}

/** Every model of the services, whether its key is there or not. */
export function hostedTargets(allowances: Allowance[], env: Options["env"] = {}): Recorded[] {
  return allowances.flatMap((a) => a.models.map((m) => ({ id: `${a.provider.id}/${m.model}`, provider: a.provider, model: m.model, label: m.label, key: env[a.secret] })));
}

/** Add as many answers to the recordings as today's allowances give. */
export async function runRecorder({ env, dir, out = dir, suites, allowances, others = [], clock, signal, source }: Options): Promise<Result> {
  const plan = allowances.map((a) => ({ ...a, key: env[a.secret], targets: hostedTargets([a], env) }));
  const ready = plan.filter((p) => p.key);
  const skipped = plan.filter((p) => !p.key).map((p) => `Skipped, because the secret ${p.secret} is not set: ${p.models.map((m) => m.label).join(", ")}`);
  if (ready.length === 0) return { ok: true, report: `${skipped.join("\n")}\n` };

  const recordings = await Promise.all(
    suites.map((suite) => {
      const previous = saved(dir, suite);
      const has = (t: Recorded) => previous?.models.some((m) => m.id === t.id);
      // A model that is not asked today keeps the answers it has.
      return start(suite, [...plan.flatMap((p) => p.targets.filter((t) => p.key || has(t))), ...others.filter(has)], previous);
    }),
  );
  // Saved once before asking anything, so that new scores after a changed check are kept as well.
  for (const r of recordings) writeRecording(out, r);

  const rows = await record({ recordings, groups: ready, clock, signal, source, onAnswer: (r) => writeRecording(out, r) });
  return { ok: ok(rows), report: `${[table(rows), ...skipped].join("\n\n")}\n` };
}

/** Those of the models that have answers missing. */
export async function unfinished({ dir, suites, targets }: Place & { targets: Recorded[] }): Promise<Recorded[]> {
  const recordings = await Promise.all(suites.map((suite) => start(suite, targets, saved(dir, suite))));
  return targets.filter((t) => recordings.some((r) => left(r, r.models.find((m) => m.id === t.id)!).length > 0));
}

/** Ask one model that runs on this machine for all that is missing, and write a recording that has no other model in it. */
export async function recordOne({ target, dir, out = dir, suites, clock, signal, source, machine }: Place & Work & { target: Recorded; machine?: string }): Promise<Result> {
  const recordings = await Promise.all(
    suites.map(async (suite) => {
      const recording = await start(suite, [target], saved(dir, suite));
      return { ...recording, models: recording.models.filter((m) => m.id === target.id) };
    }),
  );
  const rows = await record({ recordings, groups: [{ perMinute: Infinity, targets: [target] }], clock, signal, source, machine, onAnswer: (r) => writeRecording(out, r) });
  return { ok: ok(rows), report: `${table(rows)}\n` };
}

interface Parts extends Place {
  /** Holds a folder with recordings for each job. */
  parts: string;
  targets: Recorded[];
  /** Models that are asked in another way. They are part of the recording as soon as they have an answer. */
  others?: Recorded[];
}

/** Add what several jobs recorded to the recordings of the site. */
export async function collect({ dir, parts, suites, targets, others = [] }: Parts): Promise<Result> {
  const rows = new Map(targets.map((t): [string, ReportRow] => [t.id, { model: t.label, added: 0, left: 0 }]));
  const folders = readdirSync(parts).sort();
  for (const suite of suites) {
    const all = [...targets, ...others];
    const previous = saved(dir, suite);
    const before = await start(suite, all, previous);
    const after = await start(suite, all, previous, folders.flatMap((name) => saved(path.join(parts, name), suite) ?? []));
    const count = (r: Recording, id: string) => answersOf(r.models.find((m) => m.id === id) as RecordedModel).length;
    for (const [id, row] of rows) {
      row.added += count(after, id) - count(before, id);
      row.left += left(after, after.models.find((m) => m.id === id)!).length;
    }
    after.models = after.models.filter((m) => answersOf(m).length > 0);
    if (after.models.length > 0) writeRecording(dir, after);
  }
  return { ok: ok([...rows.values()]), report: `${table([...rows.values()])}\n` };
}
