// Copies the recordings, with one model that has not finished yet. Only for the time of working on the page.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

mkdirSync(".record/runs-missing", { recursive: true });
for (const name of existsSync("public/runs") ? readdirSync("public/runs") : []) {
  const recording = JSON.parse(readFileSync(`public/runs/${name}`, "utf8"));
  const rounds = recording.models.at(-1).rounds;
  rounds[1] = Object.fromEntries(Object.entries(rounds[1]).slice(0, 5));
  rounds[2] = {};
  writeFileSync(`.record/runs-missing/${name}`, JSON.stringify(recording));
}
