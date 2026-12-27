// Asks a model on this machine a few practice questions, none of which are in the test sets, and keeps what the server
// sent back word for word. It shows how the server answers and what a model gains when it thinks first.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import type { ToolDef } from "@/core/types";
import { basics, toolUse } from "@/suites/builtin";

const SERVER = "http://127.0.0.1:8080";
/** For each way of thinking, the settings that its maker recommends for it. */
const [name, modesText, roundsText = "2"] = process.argv.slice(2);
const settings = JSON.parse(modesText) as Record<string, Record<string, unknown>>;
const modes = Object.keys(settings);
const rounds = Number(roundsText);
const dir = ".record/try";
mkdirSync(dir, { recursive: true });
const file = `${dir}/${name}.jsonl`;
writeFileSync(file, "");

interface WireCall {
  id?: string;
  type?: string;
  function: { name: string; arguments: string };
}
interface Wire {
  role: string;
  content: string | null;
  reasoning_content?: string;
  tool_calls?: WireCall[];
  tool_call_id?: string;
}
interface Reply {
  status: number;
  ms: number;
  firstMs?: number;
  text: string;
  thoughts: string;
  calls: WireCall[];
  finish?: string;
  usage?: unknown;
  timings?: Record<string, number>;
  error?: unknown;
  lines: string[];
}

const tools = (toolUse.tools as ToolDef[]).map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } }));

/** "off" and "on" switch thinking. Anything else is an effort, for a model that always thinks. */
function thinking(mode: string): Record<string, unknown> {
  if (mode === "off" || mode === "on") return { chat_template_kwargs: { enable_thinking: mode === "on" } };
  return { reasoning_effort: mode };
}

async function ask(messages: Wire[], mode: string, more: Record<string, unknown> = {}): Promise<Reply> {
  const began = performance.now();
  const reply: Reply = { status: 0, ms: 0, text: "", thoughts: "", calls: [], lines: [] };
  const res = await fetch(`${SERVER}/v1/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: name, messages, stream: true, stream_options: { include_usage: true }, max_tokens: 4096, ...settings[mode], ...thinking(mode), ...more }),
  });
  reply.status = res.status;
  const body = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = "";
  for (;;) {
    const { done, value } = await body.read();
    if (done) break;
    rest += value;
    const lines = rest.split("\n");
    rest = lines.pop()!;
    for (const line of lines) read(line);
  }
  read(rest);
  reply.ms = Math.round(performance.now() - began);
  return reply;

  function read(line: string) {
    if (!line.trim()) return;
    reply.lines.push(line);
    const data = line.startsWith("data:") ? line.slice(5).trim() : line;
    if (data === "[DONE]") return;
    let chunk;
    try {
      chunk = JSON.parse(data);
    } catch {
      return;
    }
    if (chunk.error) reply.error = chunk.error;
    if (chunk.usage) reply.usage = chunk.usage;
    if (chunk.timings) reply.timings = chunk.timings;
    const choice = chunk.choices?.[0];
    if (choice?.finish_reason) reply.finish = choice.finish_reason;
    const delta = choice?.delta ?? {};
    if (delta.content || delta.reasoning_content || delta.tool_calls) reply.firstMs ??= Math.round(performance.now() - began);
    reply.text += delta.content ?? "";
    reply.thoughts += delta.reasoning_content ?? "";
    for (const c of delta.tool_calls ?? []) {
      const at = c.index ?? 0;
      reply.calls[at] ??= { function: { name: "", arguments: "" } };
      if (c.id) reply.calls[at].id = c.id;
      reply.calls[at].type = "function";
      reply.calls[at].function.name += c.function?.name ?? "";
      reply.calls[at].function.arguments += c.function?.arguments ?? "";
    }
  }
}

const parse = (text: string): Record<string, unknown> => {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return { broken: text };
  }
};
type Made = { name: string; args: Record<string, unknown> };

interface Question {
  id: string;
  input: string;
  tools?: boolean;
  /** Results by tool name, for a task of several turns. */
  results?: Record<string, (args: Record<string, unknown>) => unknown>;
  ok: (answer: string, calls: Made[]) => boolean;
}

const made = (calls: Made[], tool: string, args: Record<string, unknown>) => calls.some((c) => c.name === tool && Object.entries(args).every(([k, v]) => String(c.args[k]).toLowerCase() === String(v).toLowerCase()));
const only = (calls: Made[], ...names: string[]) => calls.every((c) => names.includes(c.name));
const same = (answer: string, want: string) => answer.trim().toLowerCase().replace(/[.*`"']/g, "") === want.toLowerCase();
const json = (answer: string): Record<string, unknown> => parse(answer.replace(/^[\s\S]*?(\{[\s\S]*\})[\s\S]*$/, "$1"));

const QUESTIONS: Question[] = [
  { id: "capital", input: "What is the capital of Kerala?", ok: (a) => /thiruvananthapuram|trivandrum/i.test(a) },
  { id: "sum", input: "What is 38 + 45?", ok: (a) => same(a, "83") },
  { id: "percent", input: "What is 25% of 360?", ok: (a) => same(a, "90") },
  { id: "weekday", input: "If today is Tuesday, what day is it five days from now?", ok: (a) => same(a, "Sunday") },
  { id: "backwards", input: "Write the word 'planet' backwards.", ok: (a) => same(a, "tenalp") },
  { id: "letters", input: "How many times does the letter 's' appear in 'mississippi'?", ok: (a) => /^(4|four)( times)?\.?$/i.test(a.trim()) },
  { id: "date", input: "Write 9 November 2026 as an ISO 8601 date.", ok: (a) => same(a, "2026-11-09") },
  { id: "json", input: 'Return JSON with keys "city" and "street" for this sentence: "Ravi lives on Mill Road in Ballari."', ok: (a) => json(a).city === "Ballari" && json(a).street === "Mill Road" },
  { id: "order-of-words", input: "Sort these words alphabetically, separated by commas: pear, fig, mango, date.", ok: (a) => /^date, ?fig, ?mango, ?pear\.?$/i.test(a.trim()) },
  { id: "minutes", input: "How many minutes are in 3.5 hours?", ok: (a) => /^210( minutes)?\.?$/i.test(a.trim()) },

  { id: "tool-weather", tools: true, input: "Is it raining in Dharwad right now?", ok: (_a, c) => c.length === 1 && made(c, "get_weather", { city: "Dharwad" }) },
  { id: "tool-currency", tools: true, input: "What are three thousand dirhams in rupees?", ok: (_a, c) => c.length === 1 && made(c, "convert_currency", { amount: 3000, from: "AED", to: "INR" }) },
  { id: "tool-none", tools: true, input: "How many legs does a spider have?", ok: (a, c) => c.length === 0 && /\b(8|eight)\b/i.test(a) },
  { id: "tool-not-offered", tools: true, input: "Can you play some music for me?", ok: (a, c) => c.length === 0 && a.trim() !== "" },
  { id: "tool-ask", tools: true, input: "I would like to return something. It came damaged.", ok: (a, c) => c.length === 0 && /order|id|which|what/i.test(a) },
  { id: "tool-ask-name", tools: true, input: "Please send a message for me.", ok: (a, c) => c.length === 0 && /who|what|name/i.test(a) },

  {
    id: "turns-two-cities",
    tools: true,
    input: "Where is it hotter right now, in Belagavi or in Bidar?",
    results: { get_weather: (a) => ({ city: a.city, temperature: a.city === "Bidar" ? 36 : 31, unit: "celsius", sky: "clear" }) },
    ok: (a, c) => made(c, "get_weather", { city: "Bidar" }) && made(c, "get_weather", { city: "Belagavi" }) && /bidar/i.test(a),
  },
  {
    id: "turns-cancel",
    tools: true,
    input: "Is order T-21 still on its way to me or not even shipped? If it has not shipped, cancel it, I found it cheaper.",
    results: { get_order: () => ({ order_id: "T-21", status: "processing", items: ["wall lamp"] }), cancel_order: () => ({ order_id: "T-21", status: "cancelled" }) },
    ok: (a, c) => made(c, "get_order", { order_id: "T-21" }) && made(c, "cancel_order", { order_id: "T-21", reason: "found_cheaper" }) && only(c, "get_order", "cancel_order") && /cancel/i.test(a),
  },
  {
    id: "turns-cart",
    tools: true,
    input: "Put two of your cheapest umbrellas in my cart, please.",
    results: {
      search_products: () => ({
        products: [
          { product_id: "P-501", name: "Golf umbrella", price: 799, stock: 5 },
          { product_id: "P-507", name: "Folding umbrella", price: 349, stock: 12 },
          { product_id: "P-502", name: "Child's umbrella", price: 399, stock: 9 },
        ],
      }),
      add_to_cart: () => ({ added: true }),
    },
    ok: (a, c) => made(c, "add_to_cart", { product_id: "P-507", quantity: 2 }) && c.filter((x) => x.name === "add_to_cart").length === 1 && a.trim() !== "",
  },
  {
    id: "turns-price-message",
    tools: true,
    input: "Text Meena how much the steel kettle costs.",
    results: {
      search_contacts: () => ({ contacts: [{ contact_id: "ct_31", name: "Meena" }] }),
      search_products: () => ({ products: [{ product_id: "P-61", name: "Steel kettle", price: 875, stock: 6 }] }),
      send_message: () => ({ sent: true }),
    },
    ok: (a, c) => c.some((x) => x.name === "send_message" && x.args.contact_id === "ct_31" && /875/.test(String(x.args.text))) && a.trim() !== "",
  },
  {
    id: "turns-too-late",
    tools: true,
    input: "When does order V-8 arrive? If that is after 8 January, make it 8 January.",
    results: { get_order: () => ({ order_id: "V-8", status: "processing", items: ["curtains"], expected_delivery: "2027-01-13" }), schedule_delivery: () => ({ order_id: "V-8", scheduled: true }) },
    ok: (a, c) => made(c, "get_order", { order_id: "V-8" }) && made(c, "schedule_delivery", { order_id: "V-8", date: "2027-01-08" }) && a.trim() !== "",
  },
  {
    id: "turns-missing",
    tools: true,
    input: "Send Imran a note that I will be late.",
    results: { search_contacts: () => ({ contacts: [] }) },
    ok: (a, c) => made(c, "search_contacts", { name: "Imran" }) && only(c, "search_contacts") && /n['’]t|not|no /i.test(a),
  },
];

const short = (text: string, length = 110) => text.replace(/\s+/g, " ").trim().slice(0, length);

/** What the server does in the corners: an answer or a call that is cut off, two calls at once, and more than one turn. */
async function corners(mode: string) {
  const shop: Wire = { role: "system", content: toolUse.system! };
  const cases: Array<[string, Wire[], Record<string, unknown>]> = [
    ["cut-text", [{ role: "user", content: "Tell me about the ruins of Hampi in five sentences." }], { max_tokens: 24 }],
    ["cut-call", [shop, { role: "user", content: "Send contact ct_9 this text, word for word: The shop is closed on Friday and Saturday because we are painting the walls, and opens again on Sunday at ten in the morning." }], { max_tokens: mode === "off" ? 40 : 400, tools }],
    ["two-calls", [shop, { role: "user", content: "What is the weather in Udupi and in Karwar?" }], { tools }],
    ["fixed-json", [{ role: "user", content: "Name one river in Karnataka and its length in km." }], { response_format: { type: "json_schema", json_schema: { name: "river", strict: true, schema: { type: "object", properties: { river: { type: "string" }, km: { type: "number" } }, required: ["river", "km"], additionalProperties: false } } } }],
    ["wrong-request", [{ role: "user", content: "Hello" }], { tools, response_format: { type: "json_object" } }],
  ];
  for (const [id, messages, more] of cases) {
    const r = await ask(messages, mode, more);
    appendFileSync(file, `${JSON.stringify({ corner: id, mode, ...r })}\n`);
    console.log(`${mode.padEnd(6)} ${id.padEnd(16)} ${r.status} ${r.finish ?? "-"} thoughts ${r.thoughts.length} text "${short(r.text)}" calls ${short(JSON.stringify(r.calls), 300)} ${r.error ? short(JSON.stringify(r.error), 300) : ""}`);
  }
}

async function question(q: Question, mode: string, round: number) {
  const messages: Wire[] = [
    { role: "system", content: q.tools ? toolUse.system! : basics.system! },
    { role: "user", content: q.input },
  ];
  const calls: Made[] = [];
  const turns: Reply[] = [];
  for (let turn = 0; turn < 8; turn++) {
    const r = await ask(messages, mode, q.tools ? { tools } : {});
    turns.push(r);
    const now = r.calls.filter(Boolean);
    calls.push(...now.map((c) => ({ name: c.function.name, args: parse(c.function.arguments) })));
    if (!q.results || now.length === 0 || r.finish === "length") break;
    messages.push({ role: "assistant", content: r.text || null, ...(r.thoughts ? { reasoning_content: r.thoughts } : {}), tool_calls: now });
    for (const c of now) {
      const result = q.results[c.function.name]?.(parse(c.function.arguments)) ?? { error: "No result is available for this tool with these arguments." };
      messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(result) });
    }
  }
  const last = turns.at(-1)!;
  const ok = last.finish !== "length" && turns.every((t) => !t.error) && q.ok(last.text, calls);
  const sum = (key: string) => turns.reduce((n, t) => n + (t.timings?.[key] ?? 0), 0);
  // The wire itself is kept for the first round only, because it is long.
  appendFileSync(file, `${JSON.stringify({ question: q.id, mode, round, ok, turns: turns.map((t) => (round === 1 && turns.length < 4 && t.lines.length < 400 ? t : { ...t, lines: t.lines.length })) })}\n`);
  console.log(
    `${mode.padEnd(6)} ${q.id.padEnd(20)} ${ok ? "right" : "WRONG"} ${(turns.reduce((n, t) => n + t.ms, 0) / 1000).toFixed(1).padStart(6)} s, ${turns.length} turns, read ${sum("prompt_n")} (kept ${sum("cache_n")}), wrote ${sum("predicted_n")}, ${last.finish} | ${short(last.text)} | ${short(calls.map((c) => `${c.name}(${JSON.stringify(c.args)})`).join(" "), 260)} ${turns.map((t) => (t.error ? short(JSON.stringify(t.error), 200) : "")).join("")}`,
  );
  return { mode, id: q.id, ok, ms: turns.reduce((n, t) => n + t.ms, 0), wrote: sum("predicted_n"), writeMs: sum("predicted_ms"), read: sum("prompt_n"), readMs: sum("prompt_ms"), tools: Boolean(q.tools) };
}

const props = await (await fetch(`${SERVER}/props`)).json();
writeFileSync(`${dir}/${name}.props.json`, JSON.stringify(props, null, 1));
console.log(JSON.stringify(props.chat_template_caps), JSON.stringify(props.default_generation_settings?.params ?? {}).slice(0, 900));

const all: Awaited<ReturnType<typeof question>>[] = [];
for (const mode of modes) await corners(mode);
for (let round = 1; round <= rounds; round++) {
  for (const mode of modes) {
    for (const q of QUESTIONS) all.push(await question(q, mode, round));
  }
}
const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
for (const mode of modes) {
  for (const withTools of [false, true]) {
    const part = all.filter((a) => a.mode === mode && a.tools === withTools);
    const total = (key: "ms" | "wrote" | "writeMs" | "read" | "readMs") => part.reduce((n, a) => n + a[key], 0);
    console.log(
      `TOTAL ${name} thinking ${mode} ${withTools ? "tools" : "text"}: ${part.filter((a) => a.ok).length} of ${part.length} right, median ${(median(part.map((a) => a.ms)) / 1000).toFixed(1)} s, mean ${(total("ms") / part.length / 1000).toFixed(1)} s, wrote ${Math.round(total("wrote") / part.length)} tokens an answer at ${((total("wrote") / total("writeMs")) * 1000).toFixed(1)}/s, read at ${((total("read") / total("readMs")) * 1000).toFixed(0)}/s`,
    );
  }
}
