"use client";

import type { TargetSummary } from "@/runner/summary";
import { headline } from "@/runner/verdicts";
import { ScoreTable } from "./score-table";

export function Leaderboard({ rows }: { rows: TargetSummary[] }) {
  if (!rows.some((r) => r.rate !== undefined)) return null;
  return (
    <section className="grid gap-3" aria-labelledby="result-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="result-heading" className="text-xl font-bold">
          Result
        </h2>
        <p className="text-sm text-muted-foreground">{headline(rows)}</p>
      </div>
      <ScoreTable rows={rows} />
    </section>
  );
}
