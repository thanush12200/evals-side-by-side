// Shared shapes. Everything else in the app speaks these.

export type Role = "system" | "user" | "assistant" | "tool";

export interface ToolDef {
  name: string;
  description: string;
  /** JSON Schema for the arguments object. */
  parameters: Record<string, unknown>;
  /** The tool only looks something up. Models are not told this; it lets a case allow extra lookups. */
  readOnly?: boolean;
}

export interface ToolCall {
  id: string;
  name: string;
  args: unknown;
  /** Why the service could not read this call. Set only when the service itself turned it down. */
  unreadable?: string;
  /** Fields the service added to the call. They go back to it unchanged on the next turn. */
  extra?: Record<string, unknown>;
}

export interface Msg {
  role: Role;
  content: string;
  /** What the assistant thought in this turn, when the service sends it. */
  thoughts?: string;
  /** Tool calls the assistant made in this turn. */
  toolCalls?: ToolCall[];
  /** For role "tool": which call this result answers. */
  toolCallId?: string;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

export type StopReason = "end" | "tool_use" | "length" | "refusal" | "error";

export type StreamEvent =
  | { type: "text"; text: string }
  /** What the model thinks before it answers. It is no part of the answer. */
  | { type: "thoughts"; text: string }
  /** The first piece of a tool call arrived. The call itself follows when it is complete. */
  | { type: "tool_start" }
  | { type: "tool_call"; call: ToolCall }
  | { type: "usage"; usage: Usage }
  /** `model` is the name the service gave for the model that answered, which can differ from the one asked for. */
  | { type: "done"; stop: StopReason; model?: string };

export type Effort = "low" | "medium" | "high";

/** How a model is run. Recorded with every result so a run can be repeated. */
export interface Settings {
  /** The same limit for every model in a run, so none is cut off sooner than another. */
  maxTokens: number;
  temperature?: number;
  /** Reasoning effort, for models that take one. Left out means the model's own default. */
  effort?: Effort;
}

/** Groq's free plan allows 8,000 tokens a minute and turns down a call whose limit is above that. */
export const DEFAULT_SETTINGS: Settings = { maxTokens: 4096 };

export interface ChatRequest {
  model: string;
  messages: Msg[];
  tools?: ToolDef[];
  maxTokens?: number;
  temperature?: number;
  effort?: Effort;
}

/** Price in US dollars per one million tokens. */
export interface Price {
  input: number;
  output: number;
}

export interface ModelInfo {
  id: string;
  label: string;
  price?: Price;
}

export interface Provider {
  id: string;
  label: string;
  /** False for providers that run with no key (demo, in-browser). */
  needsKey: boolean;
  /** Where a key is sent. Shown to the visitor before they paste one. */
  host?: string;
  listModels(key: string | undefined): Promise<ModelInfo[]>;
  chat(req: ChatRequest, key: string | undefined, signal: AbortSignal): AsyncIterable<StreamEvent>;
}

export function costOf(usage: Usage | undefined, price: Price | undefined): number | undefined {
  if (!usage || !price) return undefined;
  return (usage.inputTokens * price.input + usage.outputTokens * price.output) / 1_000_000;
}
