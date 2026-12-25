// Asks real models the built-in test sets and saves their answers in public/runs.
// Each run does as much as the day's free allowances give. The keys come from the environment, under the names in
// src/recorder/models.ts, and a service without a key is skipped.
import { appendFileSync } from "node:fs";
import { runRecorder } from "@/recorder/command";
import { RUNS_DIR } from "@/recorder/files";
import { ALLOWANCES } from "@/recorder/models";
import { defaultSleep } from "@/runner";
import { BUILTIN_SUITES } from "@/suites/builtin";

const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_STEP_SUMMARY } = process.env;

const { ok, report } = await runRecorder({
  env: process.env,
  dir: RUNS_DIR,
  suites: BUILTIN_SUITES,
  allowances: ALLOWANCES,
  clock: { now: () => performance.now(), date: () => new Date(), sleep: defaultSleep },
  // A GitHub job may last six hours. This leaves time to save and publish what was recorded.
  signal: AbortSignal.timeout(4 * 60 * 60_000),
  source: GITHUB_RUN_ID ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}` : undefined,
});
console.log(report);
if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, report);
process.exitCode = ok ? 0 : 1;
