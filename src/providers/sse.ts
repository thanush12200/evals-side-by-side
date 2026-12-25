/** Read a fetch response body as server-sent events and yield each `data:` payload. */
export async function* sseData(res: Response): AsyncGenerator<string> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, "");
        buf = buf.slice(nl + 1);
        if (line.startsWith("data:")) yield line.slice(5).trimStart();
      }
    }
    const last = buf.trim();
    if (last.startsWith("data:")) yield last.slice(5).trimStart();
  } finally {
    reader.releaseLock();
  }
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** How long the provider asked us to wait before trying again. */
    readonly retryAfterMs?: number,
    /** The limit reached is a daily one, so trying again in a minute will not help. */
    readonly daily = false,
    /** What the service itself gave as the reason. */
    readonly reason?: string,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

/** True for text about a limit that counts by the day. OpenRouter calls its limit for one model "limit_rpd". */
export function isDailyLimit(text: string): boolean {
  return /per[\s_-]?day|limit_rpd/i.test(text);
}

function reasonIn(body: string): string | undefined {
  try {
    const parsed: unknown = JSON.parse(body);
    // Google wraps its error in a list.
    const error = ((Array.isArray(parsed) ? parsed[0] : parsed) as { error?: unknown } | undefined)?.error;
    const message = typeof error === "string" ? error : (error as { message?: unknown } | undefined)?.message;
    return typeof message === "string" ? message : undefined;
  } catch {
    return undefined;
  }
}

/** Turn a failed HTTP response into a message a visitor can act on. */
export async function httpError(res: Response, who: string): Promise<ProviderError> {
  let body = "";
  try {
    body = await res.text();
  } catch {
    // no body
  }
  const daily = res.status === 429 && isDailyLimit(body);
  const hint =
    res.status === 401 || res.status === 403
      ? "The key was refused."
      : res.status === 429
        ? daily
          ? "Daily limit reached."
          : "Rate limit reached."
        : res.status === 404
          ? "Model or address not found."
          : "";
  // Google puts the wait in the body. The others send a header.
  const wait = Number(res.headers.get("retry-after")) || Number(body.match(/"retryDelay":\s*"([\d.]+)s"/)?.[1]);
  return new ProviderError(
    `${who} answered ${res.status}. ${hint} ${body.slice(0, 300)}`.trim(),
    res.status,
    Number.isFinite(wait) && wait > 0 ? wait * 1000 : undefined,
    daily,
    reasonIn(body),
  );
}
