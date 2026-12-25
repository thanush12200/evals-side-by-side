import type { Message, Messages } from "./index";
import { ORDERS, onSheet, type Order } from "./orders";

type Field = keyof Message | "remark";
const NAMES: Record<Field, string> = { letters: "English letters", script: "Kannada script", mixed: "Mixed", remark: "Remark" };
const FIELDS = Object.keys(NAMES) as Field[];
const LABEL = new RegExp(`^\\s*(${Object.values(NAMES).join("|")})\\s*:`, "i");
/** "Mixed" is left out, because it is also a word somebody may order with. */
const STRAY = new RegExp(`${NAMES.letters}|${NAMES.script}|${NAMES.remark}`, "i");
const KANNADA = /[\u0c80-\u0cff]/;
const PHONE = /[\d೦-೯](?:[ ().\-–]{0,3}[\d೦-೯]){9,}/;

const RULE = "-".repeat(60);
const INTRO = `KANNADA ORDERS, PILOT

Write each order the way you would send it to a shop, three times:

  English letters   Kannada typed in English letters, with your own spelling. Words like "packet" are fine.
  Kannada script    the same order in Kannada letters
  Mixed             in English letters, with the English words you would really use.
                    When that is the same as the first line, write it again.

A shop that sees only "Basket now" and your message must end up with exactly "Basket after".

- Say it your way, but say all that the English line says, and nothing more.
- Use digits where the English line has digits, and words where it has words.
- Leave out brands, names, phone numbers and addresses. The orders will be published.

Type after the colon and save the file. You can stop anywhere and go on later.
If something about an order is odd, say so after "Remark".

`;

/** What the sheet says about an order, above the lines to fill in. */
function printed(o: Order, i: number): string {
  const facts = [
    ["Basket now:", onSheet(o.before)],
    ["Basket after:", onSheet(o.after)],
    ...(o.reply?.type === "regex" ? [["Reply:", `the shop ${o.reply.means}`]] : []),
    ["English:", o.en],
  ];
  return `${i + 1}. ${o.title}\n\n${o.ask}\n${facts.map(([label, text]) => `${label.padEnd(15)}${text}`).join("\n")}\n`;
}

/** The sheet as it is given to a person. */
export function blankSheet(): string {
  return INTRO + ORDERS.map((o, i) => `${RULE}\n${printed(o, i)}\n${FIELDS.map((f) => `${NAMES[f]}: \n`).join("")}\n`).join("");
}

/** Lines that a person typed between the printed ones, where nothing is read. */
function strayLines(found: string[], known: string): string[] {
  const tidy = (line: string) => line.trim().replace(/\s+/g, " ");
  const own = new Set(known.split("\n").map(tidy));
  return found.map(tidy).filter((line) => line && !own.has(line)).map((line) => `this line is not after a label, so it is not read: "${line}"`);
}

/** The text after each label, and the lines above the first one. A message may go on over several lines. */
function fieldsOf(block: string): { fields: Partial<Record<Field, string>>; twice: string[]; above: string[] } {
  const lines: Partial<Record<Field, string[]>> = {};
  const twice: string[] = [];
  const above: string[] = [];
  let current: Field | undefined;
  for (const line of block.split("\n")) {
    const label = line.match(LABEL);
    if (label) {
      current = FIELDS.find((f) => NAMES[f].toLowerCase() === label[1].toLowerCase())!;
      if (lines[current]) twice.push(NAMES[current]);
    }
    if (current) (lines[current] ??= []).push((label ? line.slice(label[0].length) : line).trim());
    else above.push(line);
  }
  return { fields: Object.fromEntries(Object.entries(lines).map(([f, text]) => [f, text.join("\n").trim()])), twice, above };
}

function problemsOf(m: Message): string[] {
  const texts = Object.values(m);
  const phone = texts.map((t) => t.match(PHONE)?.[0]).find(Boolean);
  const stray = texts.map((t) => t.match(STRAY)?.[0]).find(Boolean);
  return [
    ...(["letters", "mixed"] as const).filter((f) => KANNADA.test(m[f])).map((f) => `there are Kannada letters in the line for ${NAMES[f]}.`),
    !KANNADA.test(m.script) && "there are no Kannada letters in the line for Kannada script.",
    phone && `this looks like a phone number: ${phone}`,
    stray && `the label "${stray}" is inside a message.`,
  ].filter((p) => typeof p === "string");
}

/** Read the sheet that people fill in. Only orders written in all three ways are in `messages`. */
export function readSheet(text: string): { messages: Messages; missing: string[]; problems: string[]; remarks: string[] } {
  const [top, ...blocks] = text.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ").split(/^-{20,}$/m);
  const messages: Messages = {};
  const missing: string[] = [];
  const problems: string[] = [];
  const remarks: string[] = [];
  if (blocks.length === 0) return { messages, missing, remarks, problems: ["There are no orders in this file. Is it the sheet, saved as plain text?"] };

  problems.push(...strayLines(top.split("\n"), INTRO).map((p) => `At the top: ${p}`));
  const written = new Map<string, ReturnType<typeof fieldsOf>>();
  for (const block of blocks) {
    const title = block.trim().split("\n")[0].replace(/^\d+\.\s*/, "").trim();
    if (!ORDERS.some((o) => o.title === title)) problems.push(`There is no order called "${title}".`);
    if (written.has(title)) problems.push(`"${title}" is on the sheet twice.`);
    written.set(title, fieldsOf(block));
  }
  ORDERS.forEach((o, i) => {
    const heading = `${i + 1}. ${o.title}`;
    const found = written.get(o.title);
    if (!found) return missing.push(`${o.title}: not on the sheet`);
    const { remark, letters = "", script = "", mixed = "" } = found.fields;
    const message = { letters, script, mixed };
    if (remark) remarks.push(`${heading}: ${remark}`);
    problems.push(...[...strayLines(found.above, `${o.title}\n${printed(o, i)}`), ...found.twice.map((name) => `"${name}" is there twice.`)].map((p) => `${heading}: ${p}`));
    const empty = (["letters", "script", "mixed"] as const).filter((f) => !message[f]);
    if (empty.length) return missing.push(`${heading}: ${empty.map((f) => NAMES[f]).join(", ")}`);
    problems.push(...problemsOf(message).map((p) => `${heading}: ${p}`));
    messages[o.id] = message;
  });
  return { messages, missing, problems, remarks };
}
