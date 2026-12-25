import path from "node:path";
import type { Settings } from "@/core/types";
import type { Target } from "@/runner";
import type { Suite } from "@/suites/types";
import { readRecording, writeRecording } from "./files";
import { record, type Clock, type ReportRow } from "./index";
import type { Allowance } from "./models";
import { startRecording } from "./recording";

export type { Allowance } from "./models";

/** The same for every model. The free plan on Groq allows 8,000 tokens a minute, so the limit has to stay well under that. */
const SETTINGS: Settings = { maxTokens: 4096 };
const ROUNDS = 3;

interface Options {
  /** Holds the keys, each under the name of its secret. */
  env: Record<string, string | undefined>;
  dir: string;
  suites: Suite[];
  allowances: Allowance[];
  clock: Clock;
  signal?: AbortSignal;
  source?: string;
}

const table = (rows: ReportRow[]) =>
  [
    "| Model | Answers added | Still missing | |",
    "|---|---|---|---|",
    ...rows.map((r) => `| ${r.model} | ${r.added} | ${r.left} | ${r.left === 0 ? "finished" : (r.stopped ?? "not finished")} |`),
  ].join("\n");

/** Add as many answers to the recordings in `dir` as today's allowances give. `ok` is false when answers are missing and none came. */
export async function runRecorder({ env, dir, suites, allowances, clock, signal, source }: Options): Promise<{ ok: boolean; report: string }> {
  const plan = allowances.map((a) => ({
    ...a,
    key: env[a.secret],
    targets: a.models.map((m): Target => ({ id: `${a.provider.id}/${m.model}`, provider: a.provider, model: m.model, label: m.label, key: env[a.secret] })),
  }));
  const ready = plan.filter((p) => p.key);
  const skipped = plan.filter((p) => !p.key).map((p) => `Skipped, because the secret ${p.secret} is not set: ${p.models.map((m) => m.label).join(", ")}`);
  if (ready.length === 0) return { ok: true, report: `${skipped.join("\n")}\n` };

  const recordings = await Promise.all(
    suites.map((suite) => {
      const previous = readRecording(path.join(dir, `${suite.id}.json`));
      // A model whose key is missing today keeps the answers it has.
      const targets = plan.flatMap((p) => p.targets.filter((t) => p.key || previous?.models.some((m) => m.id === t.id)));
      return startRecording({ suite, settings: SETTINGS, rounds: ROUNDS, targets, previous });
    }),
  );
  // Saved once before asking anything, so that new scores after a changed check are kept as well.
  for (const r of recordings) writeRecording(dir, r);

  const rows = await record({ recordings, groups: ready, clock, signal, source, onAnswer: (r) => writeRecording(dir, r) });
  const missing = rows.some((r) => r.left > 0);
  return { ok: !missing || rows.some((r) => r.added > 0), report: `${[table(rows), ...skipped].join("\n\n")}\n` };
}
