import type { Provider } from "@/core/types";
import { anthropic } from "./anthropic";
import { demo } from "./demo";
import { gemini, groq, openai, openrouter } from "./hosted";

export const PROVIDERS: Provider[] = [
  demo,
  anthropic,
  openai,
  openrouter,
  groq,
  gemini,
];

export function providerById(id: string): Provider | undefined {
  return PROVIDERS.find((p) => p.id === id);
}
