import type { ChatRequest, ModelInfo, Msg, Provider, StopReason, StreamEvent, ToolCall, Usage } from "@/core/types";
import { DEFAULT_SETTINGS } from "@/core/types";
import { httpError, isDailyLimit, ProviderError, sseData } from "./sse";

// Ids that name something other than a chat model.
const NOT_CHAT = /embed|whisper|tts|dall-e|image|moderation|audio|transcri|rerank|guard|speech|realtime/i;

interface Options {
  id: string;
  label: string;
  baseUrl: string;
  /** Name of the max-output-tokens field this service expects. */
  maxTokensField?: "max_tokens" | "max_completion_tokens";
  needsKey?: boolean;
  /** The service sends what a model thinks as `reasoning_content`, and takes it back with the calls it led to. */
  thoughts?: boolean;
}

function toWire(messages: Msg[], thoughts: boolean | undefined) {
  return messages.map((m) => {
    if (m.role === "tool") return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
    if (m.role === "assistant" && m.toolCalls?.length) {
      return {
        role: "assistant",
        content: m.content || null,
        ...(thoughts && m.thoughts ? { reasoning_content: m.thoughts } : {}),
        tool_calls: m.toolCalls.map((c) => ({
          ...c.extra,
          id: c.id,
          type: "function",
          function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) },
        })),
      };
    }
    return { role: m.role, content: m.content };
  });
}

function mapStop(reason: string | null | undefined): StopReason {
  if (reason === "tool_calls" || reason === "function_call") return "tool_use";
  if (reason === "length") return "length";
  if (reason === "content_filter") return "refusal";
  if (reason === "error") return "error";
  return "end";
}

function parseArgs(raw: string): unknown {
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    // Kept as text so the scorer can report that the arguments were not valid JSON.
    return { __invalid_json: raw };
  }
}

/** What llama.cpp says when it cannot take an answer apart. It does not send the answer along. */
const LLAMA_UNREADABLE = /^The model produced output that does not match the expected/;

/**
 * A tool call the service would not pass on because the model wrote it badly. Groq and llama.cpp report these
 * as failed requests. The model did answer, so it has to count as a wrong answer and not as a failed call.
 */
function unreadableCall(error: unknown): ToolCall | undefined {
  const e = (error && typeof error === "object" ? error : {}) as { message?: string; failed_generation?: unknown };
  const failed = e.failed_generation ?? (LLAMA_UNREADABLE.test(e.message ?? "") ? {} : undefined);
  if (!failed) return undefined;
  const f = (typeof failed === "object" ? failed : {}) as { reason?: string; tool_call_id?: string; attempted_arguments?: string };
  const raw = typeof failed === "string" ? failed : (f.attempted_arguments ?? "");
  return { id: f.tool_call_id ?? "call_0", name: "", args: { __invalid_json: raw }, unreadable: f.reason ?? e.message ?? "it was malformed" };
}

/** A tool call that is still arriving. */
interface PartialCall {
  index?: number;
  id: string;
  name: string;
  args: string;
  extra: Record<string, unknown>;
}

interface Piece {
  index?: number;
  id?: string;
  name?: string;
}

function isJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a piece starts another call instead of going on with the open one. By the format `index` tells, but Google has
 * left it out, or sent 0 for every call, and other services repeat the name on every piece.
 */
function startsAnother(open: PartialCall, piece: Piece): boolean {
  if (!piece.name) return false;
  const sameTool = piece.name === open.name;
  if (piece.id && (piece.index === undefined || !sameTool)) return true;
  return isJson(open.args) || (open.args !== "" && !sameTool);
}

function callFor(calls: PartialCall[], piece: Piece): PartialCall {
  const numbersAgree = (c: PartialCall) => piece.index === undefined || c.index === undefined || c.index === piece.index;
  const sameId = piece.id ? calls.findLast((c) => c.id === piece.id && numbersAgree(c)) : undefined;
  if (sameId) return sameId;
  const open = calls.findLast((c) => piece.index === undefined || c.index === piece.index);
  if (open && !startsAnother(open, piece)) return open;
  const call: PartialCall = { index: piece.index, id: "", name: "", args: "", extra: {} };
  calls.push(call);
  return call;
}

/** Any service that speaks the OpenAI chat-completions format. */
export function openAICompat(opts: Options): Provider {
  const host = new URL(opts.baseUrl).host;
  const headers = (key: string | undefined) => ({
    "content-type": "application/json",
    ...(key ? { authorization: `Bearer ${key}` } : {}),
  });

  return {
    id: opts.id,
    label: opts.label,
    needsKey: opts.needsKey ?? true,
    host,

    async listModels(key) {
      const res = await fetch(`${opts.baseUrl}/models`, { headers: headers(key) });
      if (!res.ok) throw await httpError(res, opts.label);
      const json = (await res.json()) as { data?: Array<Record<string, unknown>> };
      const out: ModelInfo[] = [];
      for (const m of json.data ?? []) {
        const id = String(m.id ?? "").replace(/^models\//, "");
        if (!id || NOT_CHAT.test(id)) continue;
        const pricing = m.pricing as { prompt?: string; completion?: string } | undefined;
        const input = pricing?.prompt !== undefined ? Number(pricing.prompt) * 1_000_000 : NaN;
        const output = pricing?.completion !== undefined ? Number(pricing.completion) * 1_000_000 : NaN;
        out.push({
          id,
          label: typeof m.name === "string" ? m.name : id,
          price: Number.isFinite(input) && Number.isFinite(output) ? { input, output } : undefined,
        });
      }
      return out.sort((a, b) => a.id.localeCompare(b.id));
    },

    async *chat(req: ChatRequest, key, signal): AsyncIterable<StreamEvent> {
      const body: Record<string, unknown> = {
        model: req.model,
        messages: toWire(req.messages, opts.thoughts),
        stream: true,
        stream_options: { include_usage: true },
        [opts.maxTokensField ?? "max_tokens"]: req.maxTokens ?? DEFAULT_SETTINGS.maxTokens,
      };
      if (req.temperature !== undefined) body.temperature = req.temperature;
      if (req.effort !== undefined) body.reasoning_effort = req.effort;
      if (req.tools?.length) {
        body.tools = req.tools.map((t) => ({
          type: "function",
          function: { name: t.name, description: t.description, parameters: t.parameters },
        }));
      }
      const res = await fetch(`${opts.baseUrl}/chat/completions`, {
        method: "POST",
        headers: headers(key),
        body: JSON.stringify(body),
        signal,
      });
      if (!res.ok) {
        const refused = res.status === 400 || res.status === 500 ? ((await res.clone().json().catch(() => undefined)) as { error?: unknown } | undefined) : undefined;
        const call = unreadableCall(refused?.error);
        if (!call) throw await httpError(res, opts.label);
        yield { type: "tool_call", call };
        yield { type: "done", stop: "tool_use" };
        return;
      }

      const partial: PartialCall[] = [];
      let stop: StopReason = "end";
      let model: string | undefined;
      let usage: Usage | undefined;
      let finished = false;

      for await (const data of sseData(res)) {
        if (data === "[DONE]") {
          finished = true;
          break;
        }
        let chunk: {
          model?: string;
          choices?: Array<{
            delta?: {
              content?: string | null;
              reasoning_content?: string | null;
              tool_calls?: Array<{ index?: number; id?: string; type?: string; function?: { name?: string; arguments?: string } }>;
            };
            finish_reason?: string | null;
          }>;
          usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
          error?: { message?: string; code?: number | string } | string;
        };
        try {
          chunk = JSON.parse(data);
        } catch {
          continue;
        }
        // Some services report a failure inside the stream with a 200 status. It must not read as an empty answer.
        if (chunk.error) {
          const e = chunk.error;
          const call = unreadableCall(e);
          if (call) {
            yield { type: "tool_call", call };
            yield { type: "done", stop: "tool_use", model };
            return;
          }
          const message = typeof e === "string" ? e : (e.message ?? "unknown error");
          const code = typeof e === "string" ? undefined : Number(e.code);
          throw new ProviderError(`${opts.label} failed mid-answer: ${message}`, Number.isFinite(code) ? code : 502, undefined, code === 429 && isDailyLimit(message), message);
        }
        if (chunk.model) model = chunk.model;
        const choice = chunk.choices?.[0];
        if (opts.thoughts && choice?.delta?.reasoning_content) yield { type: "thoughts", text: choice.delta.reasoning_content };
        if (choice?.delta?.content) yield { type: "text", text: choice.delta.content };
        for (const tc of choice?.delta?.tool_calls ?? []) {
          const { index, id, type: _type, function: fn, ...extra } = tc;
          if (partial.length === 0) yield { type: "tool_start" };
          const cur = callFor(partial, { index: index ?? undefined, id, name: fn?.name });
          if (id) cur.id = id;
          if (fn?.name && fn.name !== cur.name) cur.name += fn.name;
          if (fn?.arguments) cur.args += fn.arguments;
          Object.assign(cur.extra, extra);
        }
        if (choice?.finish_reason) {
          stop = mapStop(choice.finish_reason);
          finished = true;
        }
        // Some services send the total so far with every piece, so only the last one counts.
        if (chunk.usage) usage = { inputTokens: chunk.usage.prompt_tokens ?? 0, outputTokens: chunk.usage.completion_tokens ?? 0 };
      }

      // Half an answer must not be scored as a wrong one.
      if (!finished || stop === "error") throw new ProviderError(`${opts.label} stopped before the answer was finished.`, 502);

      if (usage) yield { type: "usage", usage };
      // A name sent once more after its call was complete looks like another call, for which nothing else ever came.
      const calls = partial.filter((c, i) => i === 0 || c.id || c.args || c.index === undefined || c.index !== partial[i - 1].index || c.name !== partial[i - 1].name);
      for (const [i, c] of calls.entries()) {
        const call: ToolCall = { id: c.id || `call_${i}`, name: c.name, args: parseArgs(c.args), ...(Object.keys(c.extra).length ? { extra: c.extra } : {}) };
        yield { type: "tool_call", call };
      }
      // A call cut off at the token limit is not a finished one, so that reason is kept.
      yield { type: "done", stop: calls.length && stop !== "length" ? "tool_use" : stop, model };
    },
  };
}
