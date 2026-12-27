"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Recording } from "@/recorder/recording";
import { dayRange, roundOf, timesRight, whoAnswered, type RecordedView } from "@/recorder/view";
import { byScore, headline } from "@/runner/verdicts";
import { Arena } from "./arena";
import { gb } from "./format";
import { ScoreTable } from "./score-table";

const link = "underline underline-offset-4 hover:text-foreground";

/** A row of buttons of which one is chosen. */
function Choice<T extends string | number>({ label, options, value, onChange }: { label: string; options: Array<{ value: T; text: string }>; value: T; onChange: (v: T) => void }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-1 rounded-lg border p-1">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={o.value === value}
          className={cn(
            "rounded-md px-3 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
            o.value === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
          onClick={() => onChange(o.value)}
        >
          {o.text}
        </button>
      ))}
    </div>
  );
}

/** Every answer of a recording. They are fetched only when asked for, because they are much larger than the page. */
function Answers({ view }: { view: RecordedView }) {
  const [recording, setRecording] = useState<Recording>();
  const [status, setStatus] = useState<"closed" | "loading" | "failed" | "open">("closed");
  const [round, setRound] = useState(1);
  const file = `/runs/${view.id}.json`;

  const open = async () => {
    if (recording) return setStatus("open");
    setStatus("loading");
    try {
      const res = await fetch(file);
      if (!res.ok) throw new Error(String(res.status));
      setRecording((await res.json()) as Recording);
      setStatus("open");
    } catch {
      setStatus("failed");
    }
  };

  const toggle = () => {
    if (status === "open") setStatus("closed");
    else if (status !== "loading") void open();
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {/* Not `disabled` while loading: that would make someone who uses the keyboard lose their place. */}
        <Button type="button" size="sm" className="aria-disabled:opacity-50" aria-expanded={status === "open"} aria-disabled={status === "loading"} onClick={toggle}>
          {status === "loading" ? "Loading…" : status === "open" ? "Hide the answers" : "See every answer"}
        </Button>
        <Button asChild variant="outline" size="sm">
          <a href={file} download>
            Download the data
          </a>
        </Button>
        {status === "failed" && (
          <p role="alert" className="text-sm text-rose-700 dark:text-rose-400">
            The answers could not be loaded. Please try again.
          </p>
        )}
      </div>
      {status === "open" && recording && (
        <Arena
          suite={recording.suite}
          models={byScore(view.rows).map((r) => ({ id: r.targetId, label: r.label }))}
          result={roundOf(recording, round)}
          rounds={{ total: view.rounds, right: (modelId, caseId) => timesRight(recording, modelId, caseId) }}
          controls={<Choice label="Round" value={round} onChange={setRound} options={Array.from({ length: view.rounds }, (_, i) => ({ value: i + 1, text: `Round ${i + 1}` }))} />}
        />
      )}
    </>
  );
}

/** What the open models ran on, and what exactly was used, for whoever wants to do the same. */
function OpenModels({ rows }: { rows: RecordedView["rows"] }) {
  const open = byScore(rows).flatMap((r) => (r.setup ? [{ id: r.targetId, label: r.label, machines: r.machines, ...r.setup }] : []));
  if (open.length === 0) return null;
  const bytes = open.map((m) => m.bytes);
  const sizes = [...new Set([Math.min(...bytes), Math.max(...bytes)].map(gb))].join(" to ");
  return (
    <div className="grid gap-2 text-sm text-muted-foreground">
      <p>
        The open models are files of {sizes}, shortened to about 4 bits a number so that they fit. That can cost a model a few right answers. They
        ran on the machine that GitHub gives to public projects for nothing: 4 processors, 16 GB of memory, no graphics card. So this cost nothing,
        and the times are those of a free machine, not of a paid service.
      </p>
      <details>
        <summary className="cursor-pointer select-none hover:text-foreground">Which files, and how to run them yourself</summary>
        <p className="mt-2">Load a file, check that its SHA-256 is the same, and start it with the llama.cpp server and the options shown.</p>
        <ul className="mt-2 grid list-disc gap-3 pl-5">
          {open.map((m) => (
            <li key={m.id}>
              <b>{m.label}</b> by {m.maker}, {gb(m.bytes)}, licence {m.licence}, from{" "}
              <a className={cn(link, "wrap-anywhere")} href={m.page}>
                {m.page.replace(/^https:\/\/(huggingface\.co\/)?/, "")}
              </a>
              <div className="text-xs wrap-anywhere">
                <a className={link} href={m.url}>
                  {m.url.split("/").at(-1)}
                </a>
                <br />
                SHA-256 {m.sha256}
                <br />
                llama.cpp {m.server}, {m.options}
                {m.machines.length > 0 && (
                  <>
                    <br />
                    Ran on {m.machines.join(", then on ")}
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

/** Real models, recorded ahead of time, so a visitor sees results without a key. */
export function Recorded({ views }: { views: RecordedView[] }) {
  const [id, setId] = useState(views[0].id);
  const view = views.find((v) => v.id === id) ?? views[0];
  return (
    <section className="grid gap-4" aria-labelledby="recorded-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="recorded-heading" className="text-2xl font-semibold tracking-tight">
          How real models did
        </h2>
        {views.length > 1 && <Choice label="Recorded sets" value={view.id} onChange={setId} options={views.map((v) => ({ value: v.id, text: v.name }))} />}
      </div>
      <div className="grid gap-1 text-sm">
        <p>{view.description}</p>
        <p className="text-muted-foreground">
          {whoAnswered(view.rows)}, {view.cases} questions, each asked {view.rounds} times. Recorded {dayRange(view.from, view.to)}.{" "}
          {headline(view.rows)}
        </p>
      </div>
      <ScoreTable rows={view.rows} rounds={view.rounds} />
      <OpenModels rows={view.rows} />
      {view.unfinished.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Not finished yet: {view.unfinished.map((m) => `${m.label} (${m.done} of ${m.of} answers)`).join(", ")}.
        </p>
      )}
      <Answers key={view.id} view={view} />
      {view.sources.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Recorded by public jobs on GitHub:{" "}
          {view.sources.map((url, i) => (
            <span key={url}>
              {i > 0 && ", "}
              <a className={link} href={url}>
                run {i + 1}
              </a>
            </span>
          ))}
          .
        </p>
      )}
    </section>
  );
}
