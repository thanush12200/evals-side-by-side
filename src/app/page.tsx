import { readRecordings, RUNS_DIR } from "@/recorder/files";
import { arrange, viewOf } from "@/recorder/view";
import { Bench } from "@/ui/bench";

export default function Page() {
  // Read when the site is built, so the results are part of the page and need no key and no waiting.
  const recordings = readRecordings(process.env.RUNS_DIR ?? RUNS_DIR);
  return <Bench recorded={arrange(recordings.map(viewOf))} />;
}
