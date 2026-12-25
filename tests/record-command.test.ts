import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProviderError } from "@/providers/sse";
import { runRecorder, type Allowance } from "@/recorder/command";
import { readRecordings } from "@/recorder/files";
import { ALLOWANCES } from "@/recorder/models";
import type { Suite } from "@/suites/types";
import { fakeClock, model } from "./fakes";

const one: Suite = { id: "one", name: "One", description: "", cases: [{ kind: "text", id: "a", input: "Say a", check: { type: "exact", value: "a" }, sample: "a" }] };
const two: Suite = { ...one, id: "two", name: "Two" };
const folder = () => mkdtempSync(path.join(tmpdir(), "runs-"));
const allowance = (secret: string, ...models: Array<ReturnType<typeof model>>): Allowance => ({
  secret,
  perMinute: 60,
  provider: models[0].provider,
  models: models.map((m) => ({ model: m.model, label: m.label })),
});
const right = (q: string) => q.replace("Say ", "");

describe("the record command", () => {
  it("writes one file per test set and says what it did", async () => {
    const dir = folder();
    const { ok, report } = await runRecorder({ env: { KEY_A: "k" }, dir, suites: [one, two], allowances: [allowance("KEY_A", model("a", right))], clock: fakeClock() });
    expect(ok).toBe(true);
    expect(readdirSync(dir).sort()).toEqual(["one.json", "two.json"]);
    expect(readRecordings(dir).map((r) => [r.suite.id, r.models[0].label, r.models[0].rounds.length])).toEqual([
      ["one", "A", 3],
      ["two", "A", 3],
    ]);
    expect(report).toContain("| A | 6 | 0 | finished |");
  });

  it("skips a service that has no key, and names the secret it needs", async () => {
    const dir = folder();
    const b = model("b", right);
    const { ok, report } = await runRecorder({ env: { KEY_A: "k" }, dir, suites: [one], allowances: [allowance("KEY_A", model("a", right)), allowance("KEY_B", b)], clock: fakeClock() });
    expect(ok).toBe(true);
    expect(b.asked).toEqual([]);
    expect(report).toContain("Skipped, because the secret KEY_B is not set: B");
    expect(readRecordings(dir)[0].models.map((m) => m.label)).toEqual(["A"]);
  });

  it("does nothing, and is not a failure, when no key is set", async () => {
    const dir = folder();
    const { ok } = await runRecorder({ env: {}, dir, suites: [one], allowances: [allowance("KEY_A", model("a", right))], clock: fakeClock() });
    expect(ok).toBe(true);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("keeps a half-finished model whose key is missing today", async () => {
    const dir = folder();
    const half = model("a", (q, time) => (time > 1 ? new ProviderError("x", 429, undefined, true) : right(q)));
    await runRecorder({ env: { KEY_A: "k" }, dir, suites: [one], allowances: [allowance("KEY_A", half)], clock: fakeClock() });
    const other = model("b", right);
    await runRecorder({ env: { KEY_B: "k" }, dir, suites: [one], allowances: [allowance("KEY_A", half), allowance("KEY_B", other)], clock: fakeClock() });
    const [rec] = readRecordings(dir);
    expect(rec.models.map((m) => [m.label, m.rounds.filter((r) => r.a).length])).toEqual([
      ["A", 1],
      ["B", 3],
    ]);
  });

  it("leaves the files alone when there is nothing left to ask", async () => {
    const dir = folder();
    const options = { env: { KEY_A: "k" }, dir, suites: [one], allowances: [allowance("KEY_A", model("a", right))] };
    await runRecorder({ ...options, clock: fakeClock() });
    const before = readFileSync(path.join(dir, "one.json"), "utf8");
    const { ok, report } = await runRecorder({ ...options, clock: fakeClock() });
    expect(readFileSync(path.join(dir, "one.json"), "utf8")).toBe(before);
    expect(ok).toBe(true);
    expect(report).toContain("| A | 0 | 0 | finished |");
  });

  it("fails when answers are missing and not one could be added", async () => {
    const refused = model("a", () => new ProviderError("x", 401));
    const { ok, report } = await runRecorder({ env: { KEY_A: "k" }, dir: folder(), suites: [one], allowances: [allowance("KEY_A", refused)], clock: fakeClock() });
    expect(ok).toBe(false);
    expect(report).toContain("| A | 0 | 3 | the service answered 401 |");
  });

  it("stops with a clear message when a saved file cannot be read", async () => {
    const dir = folder();
    writeFileSync(path.join(dir, "one.json"), '{"format":"something-else"}');
    await expect(runRecorder({ env: { KEY_A: "k" }, dir, suites: [one], allowances: [allowance("KEY_A", model("a", right))], clock: fakeClock() })).rejects.toThrow(/one\.json is not a recording/);
  });
});

describe("from a real service's answer to the saved file", () => {
  afterEach(() => vi.unstubAllGlobals());
  // Made up for this test. It is not a real key.
  const KEY = "test-key-not-real";

  it("keeps the answer and the model's name, and never the key", async () => {
    const chunk = (data: object) => `data: ${JSON.stringify(data)}\n\n`;
    const answers = [
      () => new Response('{"error":{"message":"Rate limit reached for org_01hx7abc99"}}', { status: 429, headers: { "retry-after": "3" } }),
      () => new Response(chunk({ model: "openai/gpt-oss-20b", choices: [{ delta: { content: "a" }, finish_reason: "stop" }] }) + chunk({ choices: [], usage: { prompt_tokens: 9, completion_tokens: 1 } }) + "data: [DONE]\n\n"),
    ];
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => answers[Math.min(fetchMock.mock.calls.length, 2) - 1]());
    vi.stubGlobal("fetch", fetchMock);

    const dir = folder();
    const groq = ALLOWANCES.find((a) => a.models[0].model === "openai/gpt-oss-20b")!;
    const { report } = await runRecorder({ env: { GROQ_API_KEY: KEY }, dir, suites: [one], allowances: [groq], clock: fakeClock() });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.groq.com/openai/v1/chat/completions");
    expect(init.headers).toMatchObject({ authorization: `Bearer ${KEY}` });
    expect(JSON.parse(init.body as string)).toMatchObject({ model: "openai/gpt-oss-20b", max_tokens: 4096 });
    expect(fetchMock).toHaveBeenCalledTimes(4);

    const file = readFileSync(path.join(dir, "one.json"), "utf8");
    expect(readRecordings(dir)[0].models[0]).toMatchObject({ via: "Groq", answeredBy: ["openai/gpt-oss-20b"], rounds: [{ a: { pass: true, output: "a", usage: { inputTokens: 9, outputTokens: 1 } } }, {}, {}] });
    for (const secret of [KEY, "org_01hx7abc99"]) expect(file + report).not.toContain(secret);
  });
});

describe("the list of models", () => {
  it("names each model once and has a free limit for every service", () => {
    const ids = ALLOWANCES.flatMap((a) => a.models.map((m) => `${a.provider.id}/${m.model}`));
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of ALLOWANCES) expect(a.perMinute).toBeGreaterThan(0);
  });
  it("uses only free models from OpenRouter, where the others would cost money", () => {
    const router = ALLOWANCES.filter((a) => a.provider.id === "openrouter").flatMap((a) => a.models);
    expect(router.length).toBeGreaterThan(0);
    for (const m of router) expect(m.model).toMatch(/:free$/);
  });
});
