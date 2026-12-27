import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ProviderError } from "@/providers/sse";
import { collect, hostedTargets, recordOne, runRecorder, unfinished } from "@/recorder/command";
import { readRecordings } from "@/recorder/files";
import { jobOf, OPEN_MODELS, openTarget, SERVER } from "@/recorder/open-models";
import type { Suite } from "@/suites/types";
import { fakeClock, model, setup } from "./fakes";

const suite: Suite = {
  id: "one",
  name: "One",
  description: "",
  cases: ["a", "b"].map((id) => ({ kind: "text" as const, id, input: `Say ${id}`, check: { type: "exact" as const, value: id }, sample: id })),
};
const folder = () => mkdtempSync(path.join(tmpdir(), "runs-"));
const right = (q: string) => q.replace("Say ", "");
const own = (id: string, answer: Parameters<typeof model>[1] = right) => ({ ...model(id, answer), setup });
const stopsAfter = (answers: number) => {
  let asked = 0;
  return (q: string) => (++asked > answers ? new ProviderError("x", 404) : right(q));
};

/** A folder of the site, and one with a folder for the part of each job. */
const places = () => {
  const [dir, parts] = [folder(), folder()];
  const part = (name: string) => {
    mkdirSync(path.join(parts, name), { recursive: true });
    return path.join(parts, name);
  };
  return { dir, parts, part };
};
const answers = (dir: string) => readRecordings(dir).flatMap((r) => r.models.map((m) => [m.label, m.rounds.reduce((n, round) => n + Object.keys(round).length, 0)]));

describe("recording open models, one job for each", () => {
  it("lists the models that have answers missing", async () => {
    const { dir } = places();
    const [a, b] = [own("a"), own("b")];
    expect(await unfinished({ dir, suites: [suite], targets: [a, b] })).toEqual([a, b]);
    await recordOne({ target: a, dir, out: dir, suites: [suite], clock: fakeClock() });
    expect(await unfinished({ dir, suites: [suite], targets: [a, b] })).toEqual([b]);
    expect(await unfinished({ dir, suites: [suite, { ...suite, id: "two" }], targets: [a, b] })).toEqual([a, b]);
  });

  it("asks one model what is missing, and writes its answers and nothing else", async () => {
    const { dir, parts, part } = places();
    const [a, b] = [own("a", stopsAfter(4)), own("b")];
    await recordOne({ target: a, dir, out: dir, suites: [suite], clock: fakeClock() });
    const before = readFileSync(path.join(dir, "one.json"), "utf8");

    const again = own("a");
    const { report } = await recordOne({ target: again, dir, out: part("a"), suites: [suite], clock: fakeClock(), source: "https://example.test/run/2", machine: "Fast 2" });
    expect(again.asked).toEqual(["Say a", "Say b"]);
    expect(readRecordings(part("a"))[0].models[0].rounds.map((r) => [r.a.machine, r.b.machine])).toEqual([[undefined, undefined], [undefined, undefined], ["Fast 2", "Fast 2"]]);
    expect(report).toContain("| A | 2 | 0 | finished |");
    await recordOne({ target: b, dir, out: part("b"), suites: [suite], clock: fakeClock() });
    expect(readFileSync(path.join(dir, "one.json"), "utf8")).toBe(before);
    expect(readdirSync(parts).map((name) => answers(path.join(parts, name)))).toEqual([[["A", 6]], [["B", 6]]]);

    // A model that is finished already is not copied into the part of another one either.
    await recordOne({ target: own("a"), dir, out: dir, suites: [suite], clock: fakeClock() });
    await recordOne({ target: b, dir, out: part("b"), suites: [suite], clock: fakeClock() });
    expect(answers(part("b"))).toEqual([["B", 6]]);
  });

  it("puts the parts together in the order of the list", async () => {
    const { dir, parts, part } = places();
    const [a, b, c] = [own("a", stopsAfter(3)), own("b"), own("c")];
    for (const target of [b, a]) await recordOne({ target, dir, out: part(target.id), suites: [suite], clock: fakeClock() });
    const { ok, report } = await collect({ dir, parts, suites: [suite], targets: [a, b, c] });
    expect(ok).toBe(true);
    expect(answers(dir)).toEqual([["A", 3], ["B", 6]]);
    expect(report).toContain("| A | 3 | 3 | not finished |");
    expect(report).toContain("| B | 6 | 0 | finished |");
    expect(report).toContain("| C | 0 | 6 | not finished |");
  });

  it("is a failure only when answers are missing and no job brought one", async () => {
    const { dir, parts, part } = places();
    const [a, b] = [own("a"), own("b", () => new ProviderError("x", 404))];
    const put = () => collect({ dir, parts, suites: [suite], targets: [a, b] });
    expect((await put()).ok).toBe(false);
    expect(readdirSync(dir)).toEqual([]);
    for (const target of [a, b]) await recordOne({ target, dir, out: part(target.id), suites: [suite], clock: fakeClock() });
    expect((await put()).ok).toBe(true);
    expect((await put()).ok).toBe(false);
    expect((await collect({ dir, parts, suites: [suite], targets: [a] })).ok).toBe(true);
  });

  it("goes together with the services, whose answers come from a job of their own", async () => {
    const { dir, parts, part } = places();
    const half = own("half", stopsAfter(3));
    await recordOne({ target: half, dir, out: dir, suites: [suite], clock: fakeClock() });
    const { provider } = model("hosted", right);
    const allowances = [
      { secret: "KEY", perMinute: 60, provider, models: [{ model: "hosted", label: "HOSTED" }] },
      { secret: "NO_KEY", perMinute: 60, provider, models: [{ model: "waiting", label: "WAITING" }] },
    ];
    // The job for the services does not know what the others add at the same time, and must not lose what was there.
    await runRecorder({ env: { KEY: "k" }, dir, out: part("services"), suites: [suite], allowances, others: [half], clock: fakeClock() });
    expect(answers(part("services"))).toEqual([["HOSTED", 6], ["HALF", 3]]);
    await recordOne({ target: own("half"), dir, out: part("half"), suites: [suite], clock: fakeClock() });
    await collect({ dir, parts, suites: [suite], targets: [half], others: hostedTargets(allowances) });
    expect(answers(dir)).toEqual([["HALF", 6], ["HOSTED", 6]]);
  });
});

describe("the list of open models", () => {
  it("has four to six models, each with its own name", () => {
    expect(OPEN_MODELS.length).toBeGreaterThanOrEqual(4);
    expect(OPEN_MODELS.length).toBeLessThanOrEqual(6);
    expect(new Set(OPEN_MODELS.map((m) => m.id)).size).toBe(OPEN_MODELS.length);
  });
  it.each(OPEN_MODELS.map((m) => [m.label, m] as const))("%s: is one exact file that fits the machine and that anybody may use", (_label, m) => {
    // A name such as "main" in the address would bring another file one day.
    expect(m.url).toMatch(/^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/[\w.-]+\.gguf$/);
    expect(m.url).toContain(m.page.replace("https://huggingface.co/", "/"));
    expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(m.bytes).toBeGreaterThan(1e9);
    expect(m.bytes).toBeLessThan(12.5e9);
    expect(["Apache-2.0", "MIT", "OpenMDW-1.1"]).toContain(m.licence);
    // These words go to a shell as they are.
    expect(m.id).toMatch(/^[a-z0-9.-]+$/);
    expect(m.options).toMatch(/^[\w. -]+$/);
  });
  it("runs on one exact build of the server", () => {
    expect(SERVER.url).toMatch(new RegExp(`^https://github\\.com/ggml-org/llama\\.cpp/releases/download/${SERVER.build}/llama-${SERVER.build}-bin-ubuntu-x64\\.tar\\.gz$`));
    expect(SERVER.sha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it("tells the job of each model everything that the workflow reads, so that no checksum goes missing", () => {
    const workflow = readFileSync(".github/workflows/record.yml", "utf8");
    const read = [...workflow.matchAll(/matrix\.model\.([\w.]+)/g)].map(([, name]) => name);
    expect(read).toEqual(expect.arrayContaining(["sha256", "server.sha256"]));
    for (const m of OPEN_MODELS) {
      for (const name of read) expect(name.split(".").reduce<unknown>((o, key) => (o as Record<string, unknown>)[key], jobOf(m)), `${m.id}: ${name}`).toMatch(/\S/);
    }
  });
  it("is asked on this machine, under the name that the server is given", () => {
    const [first] = OPEN_MODELS;
    expect(openTarget(first)).toMatchObject({ id: `local/${first.id}`, model: first.id, label: first.label, provider: { id: "local" }, setup: { sha256: first.sha256, server: expect.stringMatching(/^b\d+$/) } });
  });
});
