import type { Message, Messages } from "./index";
import { ORDERS } from "./orders";

const FIELDS = { "english letters": "letters", "kannada script": "script", mixed: "mixed", remark: "remark" } as const;
const NAMES: Record<keyof Message, string> = { letters: "English letters", script: "Kannada script", mixed: "Mixed" };
const LABEL = new RegExp(`^(${Object.keys(FIELDS).join("|")})\\s*:`, "i");
const KANNADA = /[\u0c80-\u0cff]/;
const PHONE = /\d(?:[ -]?\d){9,}/;

/** The text after each label. A message may go on over several lines. */
function fieldsOf(block: string): Partial<Record<keyof Message | "remark", string>> {
  const fields: Partial<Record<keyof Message | "remark", string>> = {};
  let current: keyof typeof fields | undefined;
  for (const line of block.split("\n")) {
    const label = line.match(LABEL);
    if (label) current = FIELDS[label[1].toLowerCase() as keyof typeof FIELDS];
    if (current) fields[current] = `${fields[current] ?? ""}\n${label ? line.slice(label[0].length) : line}`;
  }
  for (const key of Object.keys(fields) as Array<keyof typeof fields>) {
    fields[key] = fields[key]!.split("\n").map((l) => l.trim()).join("\n").trim();
  }
  return fields;
}

function problemsOf(m: Message): string[] {
  const phone = Object.values(m).map((t) => t.match(PHONE)?.[0]).find(Boolean);
  return [
    KANNADA.test(m.letters) && "there are Kannada letters in the line for English letters.",
    !KANNADA.test(m.script) && "there are no Kannada letters in the line for Kannada script.",
    phone && `this looks like a phone number: ${phone}`,
  ].filter((p) => typeof p === "string");
}

/** Read the sheet that people fill in. Only orders written in all three ways are in `messages`. */
export function readSheet(text: string): { messages: Messages; missing: string[]; problems: string[]; remarks: string[] } {
  const blocks = text.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").split(/^-{20,}$/m).slice(1);
  const written = new Map(blocks.map((b) => [b.trim().split("\n")[0].replace(/^\d+\.\s*/, "").trim(), fieldsOf(b)]));

  const messages: Messages = {};
  const missing: string[] = [];
  const remarks: string[] = [];
  const problems = [...written.keys()].filter((title) => !ORDERS.some((o) => o.title === title)).map((title) => `There is no order called "${title}".`);
  ORDERS.forEach((o, i) => {
    const heading = `${i + 1}. ${o.title}`;
    const fields = written.get(o.title);
    if (!fields) return missing.push(`${o.title}: not on the sheet`);
    const { remark, letters = "", script = "", mixed = "" } = fields;
    const message = { letters, script, mixed };
    if (remark) remarks.push(`${heading}: ${remark}`);
    const empty = (Object.keys(NAMES) as Array<keyof Message>).filter((k) => !message[k]);
    if (empty.length) return missing.push(`${heading}: ${empty.map((k) => NAMES[k]).join(", ")}`);
    problems.push(...problemsOf(message).map((p) => `${heading}: ${p}`));
    messages[o.id] = message;
  });
  return { messages, missing, problems, remarks };
}
