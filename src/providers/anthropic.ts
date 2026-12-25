import Anthropic from "@anthropic-ai/sdk";
import { DEFAULT_SETTINGS, type ChatRequest, type ModelInfo, type Msg, type Price, type Provider, type StopReason, type StreamEvent } from "@/core/types";
import { ProviderError } from "./sse";

// First-party list prices in dollars per million tokens. Models not listed show no cost.
const PRICES: Record<string, Price> = {
  "claude-fable-5-2": { input: 8, output: 40 },
  "claude-fable-5-1": { input: 10, output: 50 },
  "claude-fable-5": { input: 10, output: 50 },
  "claude-opus-5-5": { input: 4, output: 20 },
  "claude-opus-5": { input: 5, output: 25 },
  "claude-opus-4-8": { input: 5, output: 25 },
  "claude-opus-4-7": { input: 5, output: 25 },
  "claude-opus-4-6": { input: 5, output: 25 },
  "claude-sonnet-5-5": { input: 2, output: 10 },
  "claude-sonnet-5": { input: 2, output: 10 },
  "claude-sonnet-4-6": { input: 3, output: 15 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-haiku-4-5": { input: 1, output: 5 },
};

function client(key: string | undefined): Anthropic {
  if (!key) throw new ProviderError("Paste an Anthropic API key first.");
  // The key is the visitor's own and is sent from their browser straight to Anthropic.
  return new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
}

export function split(messages: Msg[]): { system: string | undefined; rest: Anthropic.MessageParam[] } {
  const system = messages
    .filter((m) => m.role === "system")
    .map((m) => m.content)
    .join("\n\n");
  const rest: Anthropic.MessageParam[] = [];
  for (const m of messages) {
    if (m.role === "system") continue;
    if (m.role === "tool") {
      const block: Anthropic.ToolResultBlockParam = {
        type: "tool_result",
        tool_use_id: m.toolCallId ?? "",
        content: m.content,
      };
      // Every result for one assistant turn goes back in a single user message.
      const last = rest[rest.length - 1];
      if (last?.role === "user" && Array.isArray(last.content) && last.content.every((b) => b.type === "tool_result")) {
        last.content.push(block);
      } else {
        rest.push({ role: "user", content: [block] });
      }
      continue;
    }
    if (m.role === "assistant" && m.toolCalls?.length) {
      const content: Anthropic.ContentBlockParam[] = [];
      if (m.content) content.push({ type: "text", text: m.content });
      for (const c of m.toolCalls) content.push({ type: "tool_use", id: c.id, name: c.name, input: c.args ?? {} });
      rest.push({ role: "assistant", content });
      continue;
    }
    rest.push({ role: m.role, content: m.content });
  }
  return { system: system || undefined, rest };
}

function mapStop(reason: string | null): StopReason {
  if (reason === "tool_use") return "tool_use";
  if (reason === "max_tokens") return "length";
  if (reason === "refusal") return "refusal";
  return "end";
}

function describe(err: unknown): ProviderError {
  if (err instanceof Anthropic.AuthenticationError) return new ProviderError("Anthropic refused the key.", 401);
  if (err instanceof Anthropic.RateLimitError) return new ProviderError("Anthropic rate limit reached.", 429);
  if (err instanceof Anthropic.NotFoundError) return new ProviderError("Anthropic does not know that model.", 404);
  if (err instanceof Anthropic.APIError) return new ProviderError(`Anthropic answered ${err.status}: ${err.message}`, err.status);
  if (err instanceof Error) return new ProviderError(err.message);
  return new ProviderError(String(err));
}

export const anthropic: Provider = {
  id: "anthropic",
  label: "Anthropic",
  needsKey: true,
  host: "api.anthropic.com",

  async listModels(key) {
    try {
      const out: ModelInfo[] = [];
      for await (const m of client(key).models.list()) {
        out.push({ id: m.id, label: m.display_name ?? m.id, price: PRICES[m.id] });
      }
      return out;
    } catch (err) {
      throw describe(err);
    }
  },

  async *chat(req: ChatRequest, key, signal): AsyncIterable<StreamEvent> {
    const { system, rest } = split(req.messages);
    try {
      // No fallback model is set on purpose: a bench must report the model it was asked to test.
      const stream = client(key).messages.stream(
        {
          model: req.model,
          max_tokens: req.maxTokens ?? DEFAULT_SETTINGS.maxTokens,
          // Temperature is not sent: current Claude models reject it. Effort is the control they take.
          ...(req.effort ? { output_config: { effort: req.effort } } : {}),
          ...(system ? { system } : {}),
          messages: rest,
          ...(req.tools?.length
            ? {
                tools: req.tools.map((t) => ({
                  name: t.name,
                  description: t.description,
                  input_schema: t.parameters as Anthropic.Tool.InputSchema,
                })),
              }
            : {}),
        },
        { signal },
      );
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          yield { type: "text", text: event.delta.text };
        } else if (event.type === "content_block_start" && event.content_block.type === "tool_use") {
          yield { type: "tool_start" };
        }
      }
      const final = await stream.finalMessage();
      for (const block of final.content) {
        if (block.type === "tool_use") {
          yield { type: "tool_call", call: { id: block.id, name: block.name, args: block.input } };
        }
      }
      yield {
        type: "usage",
        usage: { inputTokens: final.usage.input_tokens, outputTokens: final.usage.output_tokens },
      };
      yield { type: "done", stop: mapStop(final.stop_reason), model: final.model };
    } catch (err) {
      throw describe(err);
    }
  },
};
