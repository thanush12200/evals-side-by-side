"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ModeToggle } from "@/components/mode-toggle";
import { Button } from "@/components/ui/button";
import { DEFAULT_SETTINGS, type Settings } from "@/core/types";
import { demo } from "@/providers/demo";
import type { RecordedView } from "@/recorder/view";
import { runSuite, type Cell, type RunResult, type Target } from "@/runner";
import { summarise } from "@/runner/summary";
import { basics } from "@/suites/builtin";
import type { Suite } from "@/suites/types";
import { Arena } from "./arena";
import { count, usd } from "./format";
import { Leaderboard } from "./leaderboard";
import { download, estimateCost, loadHistory, resultOf, saveToHistory, toCsv, toRecord, viewOf, type ModelView, type RunRecord } from "./record";
import { Recorded } from "./recorded";
import { field, Setup } from "./setup";

/** What is on screen: the test set and models a result belongs to. */
interface Shown {
  suite: Suite;
  models: ModelView[];
  /** Present only for a run made in this session, so failed cases can be retried. */
  targets?: Target[];
}

export function Bench({ recorded }: { recorded: RecordedView[] }) {
  const [suite, setSuite] = useState<Suite>(basics);
  const [targets, setTargets] = useState<Target[]>([]);
  const [shared, setShared] = useState<Settings>(DEFAULT_SETTINGS);
  const [result, setResult] = useState<RunResult>({});
  const [shown, setShown] = useState<Shown | null>(null);
  const [running, setRunning] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [history, setHistory] = useState<RunRecord[]>([]);
  const abort = useRef<AbortController | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);

  // Streamed updates are collected and painted once per frame, so a large run stays smooth.
  const pending = useRef<Cell[]>([]);
  const frame = useRef<number | null>(null);
  const queueCell = useCallback((cell: Cell) => {
    pending.current.push(cell);
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const batch = pending.current;
      pending.current = [];
      setResult((prev) => {
        const next = { ...prev };
        for (const c of batch) next[c.targetId] = { ...next[c.targetId], [c.caseId]: c };
        return next;
      });
    });
  }, []);

  useEffect(() => {
    // Start with the scripted demo models so Run works before any key is pasted.
    demo.listModels(undefined).then((models) => {
      setHistory(loadHistory());
      setTargets(models.map((m) => ({ id: `demo/${m.id}`, provider: demo, model: m.id, label: m.label, price: m.price, settings: DEFAULT_SETTINGS })));
    });
  }, []);

  const summary = useMemo(
    () => (shown ? summarise(result, shown.suite, shown.models.map((m) => ({ id: m.id, label: m.label }) as Target)) : []),
    [result, shown],
  );
  const total = shown ? shown.suite.cases.length * shown.models.length : 0;
  const finished = summary.reduce((n, s) => n + s.scored + s.errors, 0);
  const failedToRun = summary.reduce((n, s) => n + s.errors, 0);
  const estimate = useMemo(() => estimateCost(suite, targets), [suite, targets]);

  const execute = async (runTargets: Target[], runSuiteDef: Suite, previous?: RunResult) => {
    const ctl = new AbortController();
    abort.current = ctl;
    const withSettings = runTargets.map((t) => ({ ...t, settings: { ...shared, ...(t.settings?.effort ? { effort: t.settings.effort } : {}) } }));
    const models = withSettings.map((t) => viewOf(t, shared));
    setShown({ suite: runSuiteDef, models, targets: withSettings });
    if (!previous) setResult({});
    setConfirming(false);
    setRunning(true);
    try {
      const final = await runSuite({
        suite: runSuiteDef,
        targets: withSettings,
        signal: ctl.signal,
        previous,
        only: previous ? (t, c) => previous[t]?.[c]?.status === "error" || previous[t]?.[c]?.status === "stopped" : undefined,
        onCell: queueCell,
      });
      setResult(final);
      const record = await toRecord(runSuiteDef, models, final, summarise(final, runSuiteDef, withSettings));
      setHistory(saveToHistory(record));
    } finally {
      setRunning(false);
    }
  };

  const start = () => {
    // Real calls cost money, so they are confirmed first. Demo models are free and start at once.
    if (estimate.calls > 0) setConfirming(true);
    else void execute(targets, suite);
    resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const openRecord = (record: RunRecord) => {
    setShown({ suite: record.suite, models: record.models });
    setResult(resultOf(record));
  };

  const hasResult = shown !== null && Object.keys(result).length > 0;

  return (
    <main className="grid gap-8">
      <header className="flex items-start justify-between gap-6">
        <div className="grid gap-2">
          <h1 className="text-3xl font-semibold tracking-tighter sm:text-4xl">Evals Side by Side</h1>
          <p className="max-w-2xl text-muted-foreground md:text-lg">
            Ask several AI models the same questions and see which one answers best, what it costs, and whether the
            difference is real or just luck.
          </p>
        </div>
        <ModeToggle />
      </header>

      {recorded.length > 0 && <Recorded views={recorded} />}

      <section className="grid gap-8" aria-label="Compare models yourself">
        {recorded.length > 0 && (
          <div className="grid gap-1 border-t pt-8">
            <h2 className="text-2xl font-semibold tracking-tight">Compare models yourself</h2>
            <p className="text-sm text-muted-foreground">Use your own questions, or your own choice of models. The demo models let you try it without a key.</p>
          </div>
        )}
        <Setup suite={suite} onSuite={setSuite} targets={targets} onTargets={setTargets} shared={shared} disabled={running} />

        <section className="grid gap-3 rounded-xl border p-5" aria-labelledby="run-heading">
          <h2 id="run-heading" className="flex items-center gap-2 font-semibold">
            <span className="grid size-6 place-items-center rounded-full bg-primary text-xs text-primary-foreground">3</span>
            Run
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            {running ? (
              <Button type="button" variant="outline" onClick={() => abort.current?.abort()}>
                Stop
              </Button>
            ) : (
              <Button type="button" onClick={start} disabled={targets.length === 0 || confirming}>
                Run {count(suite.cases.length, "case")} on {count(targets.length, "model")}
              </Button>
            )}
            {running && (
              <span className="text-sm tabular-nums text-muted-foreground" role="status" data-testid="progress">
                {finished} of {total} done
              </span>
            )}
            {!running && targets.length === 0 && <span className="text-sm text-muted-foreground">Add a model in step 2 first.</span>}
            <details className="ml-auto text-sm">
              <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">Settings</summary>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1">
                  <span className="text-xs font-medium">Longest answer, in tokens</span>
                  <input
                    className={field}
                    type="number"
                    min={64}
                    max={64000}
                    step={64}
                    value={shared.maxTokens}
                    disabled={running}
                    onChange={(e) => setShared({ ...shared, maxTokens: Math.max(64, Number(e.target.value) || DEFAULT_SETTINGS.maxTokens) })}
                  />
                  <span className="text-xs text-muted-foreground">The same for every model. Reasoning counts towards it.</span>
                </label>
                <label className="grid gap-1">
                  <span className="text-xs font-medium">Temperature</span>
                  <input
                    className={field}
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    placeholder="Model default"
                    value={shared.temperature ?? ""}
                    disabled={running}
                    onChange={(e) => setShared({ ...shared, temperature: e.target.value === "" ? undefined : Number(e.target.value) })}
                  />
                  <span className="text-xs text-muted-foreground">Leave empty for each model&apos;s default. Some models ignore or reject it.</span>
                </label>
              </div>
            </details>
          </div>

          {confirming && (
            <div role="alertdialog" aria-labelledby="confirm-title" className="grid gap-3 rounded-lg border border-amber-500/50 bg-amber-500/5 p-4">
              <h3 id="confirm-title" className="font-semibold">
                This will make {estimate.atLeast && "at least "}
                {estimate.calls} paid calls with your key
              </h3>
              <p className="text-sm text-muted-foreground">
                {estimate.usd !== undefined
                  ? `Rough cost: at least ${usd(estimate.usd)}, assuming short answers. Models that reason before answering cost more.`
                  : "The price of these models is not known here, so no estimate can be shown."}
                {estimate.unknownPrice.length > 0 && estimate.usd !== undefined && ` Not included, price unknown: ${estimate.unknownPrice.join(", ")}.`}{" "}
                Your provider bills you, not this site. You can stop the run at any time.
              </p>
              <div className="flex gap-2">
                <Button type="button" onClick={() => void execute(targets, suite)}>
                  Run and spend
                </Button>
                <Button type="button" variant="outline" onClick={() => setConfirming(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}
        </section>

        <div ref={resultsRef} className="grid gap-8">
          {hasResult && shown && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {!running && failedToRun > 0 && shown.targets && (
                  <Button type="button" size="sm" onClick={() => void execute(shown.targets!, shown.suite, result)}>
                    Retry {failedToRun} failed {failedToRun === 1 ? "case" : "cases"}
                  </Button>
                )}
                {!running && (
                  <span className="ml-auto flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={async () => download("evals-run.json", JSON.stringify(await toRecord(shown.suite, shown.models, result, summary), null, 2), "application/json")}
                    >
                      Download JSON
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => download("evals-run.csv", toCsv(shown.suite, shown.models, result), "text/csv")}>
                      Download CSV
                    </Button>
                  </span>
                )}
              </div>
              <Leaderboard rows={summary} />
              <Arena suite={shown.suite} models={shown.models} result={result} />
            </>
          )}
        </div>

        {history.length > 0 && !running && (
          <section className="grid gap-2" aria-labelledby="history-heading">
            <h2 id="history-heading" className="text-sm font-semibold">
              Your earlier runs
            </h2>
            <ul className="grid gap-1 text-sm">
              {history.map((r) => (
                <li key={r.savedAt}>
                  <button type="button" className="rounded text-left underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" onClick={() => openRecord(r)}>
                    {new Date(r.savedAt).toLocaleString()} · {r.suite.name} · {r.models.map((m) => m.label).join(", ")}
                  </button>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">Kept in this browser only. Keys are never saved with a run.</p>
          </section>
        )}
      </section>

      <footer className="border-t pt-6 text-sm text-muted-foreground">
        Built by{" "}
        <a className="underline underline-offset-4 hover:text-foreground" href="https://thanush.app">
          Thanush T
        </a>
        . Source on{" "}
        <a className="underline underline-offset-4 hover:text-foreground" href="https://github.com/thanush12200/evals-side-by-side">
          GitHub
        </a>
        .
      </footer>
    </main>
  );
}
