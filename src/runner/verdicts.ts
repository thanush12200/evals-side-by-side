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

/** Compare every model with the top one, correcting for the number of comparisons made. */
export function verdicts(rows: TargetSummary[]): Map<string, Verdict> {
  const [best, ...others] = byScore(rows.filter((s) => s.rate !== undefined));
  const out = new Map<string, Verdict>();
  if (!best) return out;
  const shared = others.some((s) => s.rate === best.rate);
  const top: Verdict = { text: shared ? "Highest score, shared" : "Highest score", tone: "best" };
  out.set(best.targetId, top);
  const adjusted = holm(others.map((s) => compare(best.byCase, s.byCase).p));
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
