"use client";

import type { RecordedRow } from "@/recorder/recording";
import type { TargetSummary } from "@/runner/summary";
import { byScore, verdicts, type Verdict } from "@/runner/verdicts";
import { gb, ms, pct, usd } from "./format";

interface Props {
  rows: Array<TargetSummary & Partial<RecordedRow>>;
  /** Set for recorded models: how many times each case was asked. */
  rounds?: number;
}

const TONE: Record<Verdict["tone"], string> = {
  best: "font-medium text-emerald-700 dark:text-emerald-400",
  tie: "text-muted-foreground",
  behind: "",
};

const head = "px-4 py-2 font-medium";
const warning = "text-xs text-amber-700 dark:text-amber-400";

/** Scores with their likely range, speed and a verdict, best first. */
export function ScoreTable({ rows, rounds }: Props) {
  const verdict = verdicts(rows);
  return (
    <>
      <div className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className={head}>Model</th>
              <th scope="col" className={head}>{rounds ? `Right all ${rounds} times` : "Score"}</th>
              <th scope="col" className={`w-56 ${head}`}>Likely range</th>
              {rounds && <th scope="col" className={head}>On average</th>}
              <th scope="col" className={head}>First word</th>
              <th scope="col" className={head}>Full answer</th>
              {!rounds && <th scope="col" className={head}>Cost</th>}
              <th scope="col" className={head}>Verdict</th>
            </tr>
          </thead>
          <tbody>
            {byScore(rows).map((s) => {
              const v = verdict.get(s.targetId);
              return (
                <tr key={s.targetId} className="border-b last:border-0" data-testid={`row-${s.targetId}`}>
                  <th scope="row" className="px-4 py-3 text-left font-medium">
                    <span className="whitespace-nowrap">{s.label}</span>
                    {s.via && (
                      <div className="text-xs font-normal text-muted-foreground">
                        {s.setup ? `${s.setup.maker}, ${gb(s.setup.bytes)}${s.setup.thinks ? ", thinks first" : ""}` : `on ${s.via}`}
                      </div>
                    )}
                    {s.answeredBy?.map(({ name, answers, of }) => (
                      <div key={name} className="text-xs font-normal wrap-anywhere text-muted-foreground">
                        {answers === of ? "answered by" : `${answers} of ${of} answers by`} {name}
                      </div>
                    ))}
                  </th>
                  <td className="px-4 py-3 tabular-nums">
                    <span className="font-semibold">{pct(s.rate)}</span>{" "}
                    <span className="text-muted-foreground">
                      {s.passes}/{s.scored}
                    </span>
                    {s.cutOff > 0 && (
                      <div className={warning}>
                        {s.cutOff} {rounds ? (s.cutOff === 1 ? "answer " : "answers ") : ""}cut off at the token limit
                      </div>
                    )}
                    {s.errors > 0 && <div className={warning}>{s.errors} failed to run, not counted</div>}
                  </td>
                  <td className="px-4 py-3">
                    {s.rate !== undefined && (
                      <div className="flex min-w-44 items-center gap-2">
                        <div className="relative h-2 flex-1 rounded-full bg-muted" aria-hidden>
                          <div className="absolute inset-y-0 rounded-full bg-foreground/25" style={{ left: `${s.low * 100}%`, width: `${(s.high - s.low) * 100}%` }} />
                          <div className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground" style={{ left: `${s.rate * 100}%` }} />
                        </div>
                        <span className="w-20 text-xs tabular-nums text-muted-foreground">
                          {pct(s.low)} to {pct(s.high)}
                        </span>
                      </div>
                    )}
                  </td>
                  {rounds && <td className="px-4 py-3 tabular-nums">{pct(s.average)}</td>}
                  <td className="px-4 py-3 tabular-nums">{ms(s.medianFirstTokenMs)}</td>
                  <td className="px-4 py-3 tabular-nums">{ms(s.medianTotalMs)}</td>
                  {!rounds && <td className="px-4 py-3 tabular-nums">{usd(s.cost)}</td>}
                  <td className="px-4 py-3">{v && <span className={TONE[v.tone]}>{v.text}</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer select-none hover:text-foreground">How to read this</summary>
        <ul className="mt-2 grid list-disc gap-1 pl-5">
          {rounds && (
            <li>
              <b>Right all {rounds} times</b> counts a question only when the model got it right every time it was asked. A model that
              is right only sometimes cannot be relied on. <b>On average</b> counts every answer.
            </li>
          )}
          <li>
            <b>Likely range</b> is where the true score probably lies (a 95% interval). Few cases give a wide range. When
            two ranges overlap a lot, the models may not really differ.
          </li>
          <li>
            <b>Verdict</b> compares each model with the top one, case by case, and allows for the number of models compared.
            &quot;No clear difference&quot; means the gap could be luck.
          </li>
          {!rounds && <li>Each case is run once. A model can answer differently on another run, and the range does not cover that.</li>}
          <li>
            Times are medians{rounds ? "" : " and depend on your connection"}. First word includes any time the model spent reasoning.
            {rounds && rows.some((r) => !r.setup) && " Services were asked from GitHub's servers, each on its free plan."}
            {rows.some((r) => r.setup) &&
              " Open models were timed on GitHub's free machine. Its type of processor changes from run to run and decides the speed, so small differences between models say nothing."}
          </li>
          {rows.some((r) => r.errors > 0) && <li>Cases that failed to run are left out of that model&apos;s score. Use &quot;Retry failed cases&quot; to fill them in.</li>}
        </ul>
      </details>
    </>
  );
}
