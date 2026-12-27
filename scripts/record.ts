// Asks real models the built-in test sets and saves their answers in public/runs.
//
//   record.mjs              asks the services whose keys are in the environment
//   record.mjs services     the same, but the answers wait in .record/parts, as they do for every job of the workflow
//   record.mjs open <id>    asks the open model that a llama.cpp server on this machine is running
//   record.mjs todo         prints the open models that have answers missing, for the workflow
//   record.mjs collect      saves everything that waits in .record/parts
//
// The services are listed in src/recorder/models.ts, the open models in src/recorder/open-models.ts.
import { appendFileSync } from "node:fs";
import { cpus } from "node:os";
import path from "node:path";
import { collect, hostedTargets, recordOne, runRecorder, unfinished, type Result } from "@/recorder/command";
import { RUNS_DIR } from "@/recorder/files";
import { ALLOWANCES } from "@/recorder/models";
import { OPEN_MODELS, openTarget, SERVER } from "@/recorder/open-models";
import { defaultSleep } from "@/runner";
import { BUILTIN_SUITES } from "@/suites/builtin";

const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_STEP_SUMMARY } = process.env;
const [command = "", id] = process.argv.slice(2);

const place = { dir: RUNS_DIR, suites: BUILTIN_SUITES };
const parts = path.join(".record", "parts");
const open = OPEN_MODELS.map(openTarget);
const work = (hours: number) => ({
  clock: { now: () => performance.now(), date: () => new Date(), sleep: defaultSleep },
  // A GitHub job may last six hours. This leaves time to load a model, and to hand over what was recorded.
  signal: AbortSignal.timeout(hours * 60 * 60_000),
  source: GITHUB_RUN_ID ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}` : undefined,
});

const services = (out?: string) => runRecorder({ ...place, ...work(4), out, env: process.env, allowances: ALLOWANCES, others: open });

async function todo(): Promise<Result> {
  const missing = await unfinished({ ...place, targets: open });
  const models = OPEN_MODELS.filter((m) => missing.some((t) => t.model === m.id));
  return { ok: true, report: JSON.stringify(models.map(({ id, label, url, sha256, options }) => ({ id, label, url, sha256, options, server: SERVER }))) };
}

async function one(): Promise<Result> {
  const target = open.find((t) => t.model === id);
  if (!target) throw new Error(`There is no open model "${id}". The list has: ${OPEN_MODELS.map((m) => m.id).join(", ")}`);
  return recordOne({ ...place, ...work(5), out: path.join(parts, target.model), target, machine: cpus()[0]?.model.trim() });
}

const commands: Record<string, () => Promise<Result>> = {
  "": () => services(),
  services: () => services(path.join(parts, "services")),
  open: one,
  todo,
  collect: () => collect({ ...place, parts, targets: open, others: hostedTargets(ALLOWANCES) }),
};
if (!commands[command]) throw new Error(`"${command}" is not one of: ${Object.keys(commands).filter(Boolean).join(", ")}`);

const { ok, report } = await commands[command]();
console.log(report);
if (GITHUB_STEP_SUMMARY && command !== "todo") appendFileSync(GITHUB_STEP_SUMMARY, report);
process.exitCode = ok ? 0 : 1;
