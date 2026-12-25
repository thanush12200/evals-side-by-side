import type { Provider } from "@/core/types";
import { gemini, groq, openrouter } from "@/providers/hosted";

/** Models that share one free allowance, asked one after the other. */
export interface Allowance {
  /** Name of the repository secret that holds the key. */
  secret: string;
  provider: Provider;
  /** Kept a little under the limit the service gives. */
  perMinute: number;
  models: Array<{ model: string; label: string }>;
}

/** The models on the front page. Groq and Gemini count each model on its own. OpenRouter counts them together. */
export const ALLOWANCES: Allowance[] = [
  { secret: "GROQ_API_KEY", provider: groq, perMinute: 8, models: [{ model: "openai/gpt-oss-120b", label: "GPT-OSS 120B" }] },
  { secret: "GROQ_API_KEY", provider: groq, perMinute: 8, models: [{ model: "openai/gpt-oss-20b", label: "GPT-OSS 20B" }] },
  { secret: "GROQ_API_KEY", provider: groq, perMinute: 8, models: [{ model: "qwen/qwen3.8-27b", label: "Qwen 3.8 27B" }] },
  { secret: "GEMINI_API_KEY", provider: gemini, perMinute: 4, models: [{ model: "gemini-helium", label: "Gemini Helium" }] },
  { secret: "GEMINI_API_KEY", provider: gemini, perMinute: 4, models: [{ model: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" }] },
  {
    secret: "OPENROUTER_API_KEY",
    provider: openrouter,
    perMinute: 16,
    models: [
      { model: "z-ai/glm-5.3:free", label: "GLM 5.3" },
      { model: "nvidia/nemotron-3-ultra-550b-a55b:free", label: "Nemotron 3 Ultra" },
      { model: "google/gemma-4-31b-it:free", label: "Gemma 4 31B" },
    ],
  },
];
