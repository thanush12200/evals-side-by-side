import type { Provider, StreamEvent } from "@/core/types";
import { ProviderError } from "@/providers/sse";
import { runSuite, type Cell, type Target } from "@/runner";
import { Closed, Gate, type Clock } from "./gate";
import { left, type Answer, type RecordedModel, type Recording } from "./recording";

export type { Clock } from "./gate";

/** Models that draw on one allowance. They take turns. */
export interface Group {
  perMinute: number;
  targets: Target[];
}

/** What one run did for one model. It is printed in public logs, so it never holds anything that could name the account. */
export interface ReportRow {
  model: string;
  /** Answers added in this run. */
  added: number;
  /** Answers still missing. */
  left: number;
  stopped?: string;
}

interface Options {
  recordings: Recording[];
  groups: Group[];
  clock: Clock;
  /** Ends the job early. What was answered so far is kept. */
  signal?: AbortSignal;
  /** Link to the public run that is making these answers. */
  source?: string;
  /** The processor of this machine, when the models run on it. */
  machine?: string;
  /** Called after each new answer, so that it can be saved at once. */
  onAnswer?: (recording: Recording) => void;
}

/** A model whose service asks for a longer wait than this is done for the day. */
const LONGEST_WAIT_MS = 2 * 60_000;
/** Three waits of this length outlast any limit that counts by the minute. */
const SHORTEST_WAIT_MS = 20_000;
const FAILURES_IN_A_ROW = 3;
/** Key refused, payment needed, not allowed, not found. Asking again will not help. */
const HOPELESS = new Set([401, 402, 403, 404]);
/** The service did not accept the request itself, so its reason says what to fix. */
const BAD_REQUEST = new Set([400, 413, 422]);

/** Take out addresses, and anything long enough to be an id or a key. */
function withoutIds(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w.-]+/g, "…")
    .replace(/(?=[\w-]*\d)[\w-]{8,}|[\w-]{24,}/g, "…")
    .slice(0, 200);
}

function failedInARow(last: ProviderError | undefined): string {
  const what = "three calls in a row failed";
  if (last?.status === undefined) return what;
  const reason = BAD_REQUEST.has(last.status) && last.reason ? `: ${withoutIds(last.reason)}` : "";
  return `${what}, the last with ${last.status}${reason}`;
}

/** What a service says about a call is its own text, which can name the account. The recording is public. */
function withoutIdsIn(event: StreamEvent): StreamEvent {
  if (event.type !== "tool_call" || !event.call.unreadable) return event;
  return { ...event, call: { ...event.call, unreadable: withoutIds(event.call.unreadable) } };
}

/** Make a provider wait its turn at a gate, and hear about each failed call. */
function behind(gate: Gate, provider: Provider, onError: (err: unknown) => void): Provider {
  return {
    ...provider,
    async *chat(req, key, signal) {
      await gate.pass(signal);
      try {
        for await (const event of provider.chat(req, key, signal)) yield withoutIdsIn(event);
      } catch (err) {
        onError(err);
        throw err;
      }
    },
  };
}

function toAnswer(cell: Cell, at: Date, { source, machine }: Options): Answer {
  return {
    at: at.toISOString(),
    source,
    machine,
    answeredBy: cell.answeredBy,
    pass: Boolean(cell.score?.pass),
    detail: cell.score?.detail ?? "",
    unasked: cell.score?.unasked,
    output: cell.output,
    // What a service adds to a call is for its own use on the next turn, and is no part of the answer.
    toolCalls: cell.toolCalls.map(({ extra: _extra, ...call }) => call),
    stop: cell.stop,
    outOfTurns: cell.outOfTurns,
    cutOff: cell.cutOff,
    steps: cell.steps,
    firstTokenMs: cell.firstTokenMs === undefined ? undefined : Math.round(cell.firstTokenMs),
    totalMs: cell.totalMs === undefined ? undefined : Math.round(cell.totalMs),
    usage: cell.usage,
  };
}

async function recordModel(target: Target, gate: Gate, opts: Options): Promise<ReportRow> {
  const { clock } = opts;
  const ctl = new AbortController();
  let stopped: string | undefined;
  const stop = (why: string) => {
    stopped ??= why;
    ctl.abort();
  };
  const outOfTime = () => stop("ran out of time");
  if (opts.signal?.aborted) outOfTime();
  opts.signal?.addEventListener("abort", outOfTime, { once: true });

  let lastError: ProviderError | undefined;
  const provider = behind(gate, target.provider, (err) => {
    lastError = err instanceof ProviderError ? err : undefined;
    if (lastError?.daily) {
      // The limit can be this model's own, so the next one still gets to ask once.
      stop("reached the day's limit");
    } else if (lastError?.status !== undefined && HOPELESS.has(lastError.status)) {
      stop(`the service answered ${lastError.status}`);
    }
  });
  const mine = opts.recordings.flatMap((recording) => recording.models.filter((m) => m.id === target.id).map((model) => ({ recording, model })));
  let added = 0;
  let failures = 0;

  const askRound = (recording: Recording, model: RecordedModel, round: number) =>
    runSuite({
      suite: { ...recording.suite, cases: recording.suite.cases.filter((c) => !model.rounds[round][c.id]) },
      targets: [{ ...target, provider, settings: recording.settings }],
      perTarget: 1,
      signal: ctl.signal,
      // A clock that stands still while we wait for a turn.
      now: () => clock.now() - gate.waitedMs,
      sleep: async (ms, signal) => {
        if (ms > LONGEST_WAIT_MS) {
          const why = `was asked to wait ${Math.round(ms / 60_000)} minutes`;
          stop(why);
          throw new Closed(why);
        }
        await gate.wait(Math.max(ms, SHORTEST_WAIT_MS), signal);
      },
      onCell: (cell) => {
        if (cell.status === "error" && ++failures === FAILURES_IN_A_ROW) stop(failedInARow(lastError));
        if (cell.status !== "done") return;
        failures = 0;
        added++;
        const at = clock.date();
        model.rounds[round][cell.caseId] = toAnswer(cell, at, opts);
        recording.updatedAt = at.toISOString();
        opts.onAnswer?.(recording);
      },
    });

  for (const { recording, model } of mine) {
    for (let round = 0; round < recording.rounds && !stopped; round++) await askRound(recording, model, round);
  }
  return { model: target.label, added, left: mine.reduce((n, m) => n + left(m.recording, m.model).length, 0), stopped };
}

/** Ask the models everything that is still missing, until it is all there or their services have had enough for today. */
export async function record(opts: Options): Promise<ReportRow[]> {
  const rows = await Promise.all(
    opts.groups.map(async (group) => {
      const gate = new Gate(group.perMinute, opts.clock);
      const out: ReportRow[] = [];
      for (const target of group.targets) out.push(await recordModel(target, gate, opts));
      return out;
    }),
  );
  return rows.flat();
}
