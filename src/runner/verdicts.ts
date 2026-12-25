import { compare, holm } from "@/stats";
import type { TargetSummary } from "./summary";

export interface Verdict {
  text: string;
  tone: "best" | "tie" | "behind";
}

/** Highest score first. Models without a score go last. */
export function byScore<T extends TargetSummary>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
}

/** The chance that a model is behind another one by luck. 1 when it did as well or better on the cases both finished. */
function pBehind(s: TargetSummary, top: TargetSummary): number {
  const { onlyA, onlyB, p } = compare(top.byCase, s.byCase);
  return onlyA > onlyB ? p : 1;
}

/** Compare every model with the top one, correcting for the number of comparisons made. One model alone gets no verdict. */
export function verdicts(rows: TargetSummary[]): Map<string, Verdict> {
  const [best, ...others] = byScore(rows.filter((s) => s.rate !== undefined));
  const out = new Map<string, Verdict>();
  if (others.length === 0) return out;
  const tops = [best, ...others.filter((s) => s.rate === best.rate)];
  // A model that finished only a few cases cannot show that another one is behind.
  const fullest = tops.filter((t) => t.scored === Math.max(...tops.map((x) => x.scored)));
  const top: Verdict = { text: tops.length > 1 ? "Highest score, shared" : "Highest score", tone: "best" };
  out.set(best.targetId, top);
  // A model is behind a shared top only when it is behind each of the models that share it.
  const adjusted = holm(others.map((s) => Math.max(...fullest.map((t) => pBehind(s, t)))));
  others.forEach((s, i) => {
    const p = adjusted[i];
    if (p < 0.05) out.set(s.targetId, { text: `Behind the top (p ${p < 0.001 ? "< 0.001" : `= ${p.toFixed(3)}`})`, tone: "behind" });
    else out.set(s.targetId, s.rate === best.rate ? top : { text: "No clear difference from the top", tone: "tie" });
  });
  return out;
}

/** The result in one sentence. */
export function headline(rows: TargetSummary[]): string {
  const all = [...verdicts(rows).values()];
  if (all.length < 2) return "";
  const level = all.filter((v) => v.tone !== "behind").length;
  const cases = Math.max(...rows.map((r) => r.scored + r.errors + r.pending));
  return level > 1 ? `${level} models are too close to call on ${cases} cases.` : "One model is clearly ahead on this test set.";
}
