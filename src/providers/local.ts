import { openAICompat } from "./openai-compat";

/**
 * A llama.cpp server on this machine, which holds one model. Only the recorder asks it. It is left out of the list for
 * visitors, because the page may not reach a server on their own machine.
 */
export const local = openAICompat({ id: "local", label: "llama.cpp", baseUrl: "http://127.0.0.1:8080/v1", needsKey: false, thoughts: true });
