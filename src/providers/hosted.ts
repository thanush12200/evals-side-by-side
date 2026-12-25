import { openAICompat } from "./openai-compat";

export const openai = openAICompat({ id: "openai", label: "OpenAI", baseUrl: "https://api.openai.com/v1", maxTokensField: "max_completion_tokens" });
export const openrouter = openAICompat({ id: "openrouter", label: "OpenRouter", baseUrl: "https://openrouter.ai/api/v1" });
export const groq = openAICompat({ id: "groq", label: "Groq", baseUrl: "https://api.groq.com/openai/v1" });
export const gemini = openAICompat({ id: "gemini", label: "Google Gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai" });
