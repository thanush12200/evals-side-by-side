import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Recording } from "./recording";

/** Where the site keeps its recordings. The browser fetches the same files from /runs. */
export const RUNS_DIR = path.join("public", "runs");

export function readRecording(file: string): Recording | undefined {
  if (!existsSync(file)) return undefined;
  const raw = JSON.parse(readFileSync(file, "utf8")) as Recording;
  if (raw.format !== "evals-recording/1") throw new Error(`${file} is not a recording this version can read.`);
  return raw;
}

export function readRecordings(dir: string): Recording[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => readRecording(path.join(dir, name))!);
}

export function writeRecording(dir: string, recording: Recording): void {
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${recording.suite.id}.json`);
  // Written beside the old file and then swapped in, so a job that is killed cannot leave half a file.
  writeFileSync(`${file}.tmp`, `${JSON.stringify(recording, null, 1)}\n`);
  renameSync(`${file}.tmp`, file);
}
