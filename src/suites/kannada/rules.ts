import { closest, plain } from "@/lib/sound";
import type { Line } from "@/suites/types";
import { CATALOGUE } from "./shop";

/** What the shop answers. `basket` is the whole basket afterwards, left out when the message changes nothing. */
export interface Outcome { basket?: Line[]; reply: string }

/** What people also call the things, by a word of the shop's names or by the id. Some are English words as they sound when written in Kannada. */
const ALSO: Record<string, string> = {
  curd: "dahi yogurt kard", butter: "makhan batar", eggs: "egg anda tatti", onion: "ulligaddi neerulli pyaz aaniyan", potato: "aloo batate urulagadde", tomato: "tamate tamoto hannu", garlic: "bellolli lasun garlik", ginger: "hasi adrak jinjar", chilli: "mirchi",
  "ಮೆಣಸಿನ": "khara kharad achakhara menasinakayipudi", coriander: "kothmiri dhania", coriander_leaves_1bunch: "cilantro", leaves: "leaf ele", curry: "kadipatta", banana: "bale hannu", lemon: "nimbe limbe hannu limbehannu limbekayi nimbu lime", tamarind: "hunchi imli hunasehuli", rice: "rais",
  poha: "beaten rice", atta: "flour hittu chapati", ragi: "finger millet", maida: "flour hittu myda purpose", rava: "semolina", dal: "byali dahl bale", toor: "arhar tuvar", urad: "uddu udad blackgram", chana: "kadli bengalgram", "ಕಾಳು": "greengram",
  groundnut: "peanut shenga kadale kayi beeja nelagadale", salt: "namak", sugar: "sakri cheeni", jaggery: "jagari", turmeric: "haldi", cumin: "jeera", seeds: "kaalu", mustard: "sasvi sasivekaalu", sunflower: "kanti sun flower flavar sanflavar", coconut: "kobbari tenginakayi", oil: "aayil yanni",
  coconut_oil_500ml: "kobbarienne", groundnut_oil_1l: "shengaenne peanutoil", tea: "chai cha chaya tee", coffee: "kaapi", powder: "paudar podi", biscuits: "bisket", glucose: "parle parleg glukos", marie: "mari marigold", rusk: "toast tost", vermicelli: "semiya sevai seviyan shavgi shamige",
  detergent: "ditarjent washing batte", detergent_powder_1kg: "surf", dishwash: "vim dish vessel utensil dishwashing", bathing: "bath snana jalaka mai body", "ಸೋಪು": "soap sabun", toothpaste: "tooth paste pest hallujjuva colgate kolget", agarbatti: "oodubatti oodina kaddi oodinakaddi incense",
  matchbox: "match benki pottana potna kaddi pettige petti kaddipettige maachis myach",
};

/** Everyday words by what they mean: a number, a unit and how much it holds, or what to do. "last" is for verbs that follow their thing. */
const WORDS: Record<string, string> = {
  "0": "zero", "0.25": "quarter pav", "0.5": "half ardha", "0.75": "mukkaalu", "1": "a an one ondu vandu", "1.5": "onduvare", "2": "two couple eradu erdu yardu yaradu yarad", "2.5": "eraduvare", "3": "three mooru", "3.5": "mooruvare", "+0.5": "andhalf vare", "4": "four naalku naaku", "5": "five aidu aydu",
  "6": "six aaru", "7": "seven elu eelu", "8": "eight entu", "9": "nine ombattu", "10": "ten hattu", "11": "eleven hannondu", "12": "twelve hanneradu", "15": "fifteen hadinaidu", "20": "twenty ippattu", "25": "ippattaidu", "30": "thirty moovattu", "40": "forty nalvattu", "50": "fifty aivattu",
  "100": "hundred nooru", "200": "innooru", "250": "innooraivattu", "300": "munnooru", "400": "naanooru", "500": "ainooru", "600": "aarnooru", "700": "elunooru", "750": "elnooraivattu", "800": "entnooru", "1000": "thousand saavira", "1000 g": "kg kilo kilogram keji l lt lit ltr litre liter",
  "1 g": "g gm gram ml mili", "1 pcs": "piece pc nos", "12 pcs": "dozen dajan darjan", "1 bunch": "bunch kattu bundle", "1 rs": "rupees rupayi rs", "1 packet": "packet paket pkt pack pyak box baks bottle bag bar loaf loaves tin cover kavar pouch chila batali batli",
  big: "big bigger biggest large larger largest dodda doddadu", small: "small smaller smallest sanna sannadu chikka chikkadu", add: "add want need give get send bring buy put take include deliver parcel",
  "add last": "beku byaku bekagide bekittu bekagittu kodi kottubidi kodtira koduvira haki hakkodi kalsi kalisi kaluhisi serisi tanni tagondu banni tagotini", drop: "remove rimoov delete cancel kyansal drop clear empty skip forget scrap",
  "drop last": "beda byada tegi tagi tege tegdu tegedu raddu khali bekagilla bekilla", set: "make set keep leave update", "set last": "madi irali bidi", only: "only just bari", "only last": "matra saaku ashte", swap: "replace change chenj swap switch exchange", "swap last": "badalisi",
  ask: "price prais rate ret cost available", "ask last": "eshtu eshtagutte aagutte dara ide ideya ideyenri unta sigutta siguttade aiti aitenri heli", not: "not no", "not last": "alla", old: "insteadof except", "old last": "badalu badli badalagi bittu",
  no: "sorry kshamisi wait actually illa instead", more: "more extra increase innu jasti hecchu hecchisi", "more 1": "another innondu mattondu", less: "less fewer reduce decrease kammi kadime", to: "to", "to last": "ke ge", with: "with by for", ",": "and but plus mattu matte haagu nantara aamele",
  each: "each tala", all: "all everything ella yella ellanu basket cart order ardar list butti rest ulida ulididdella baaki total bill ottu", or: "or athava", also: "also too kooda saha", it: "it that this adu adannu idu",
  lacking: "chicken mutton fish meenu neeru water pasta chikoo pudina menasu porake tissue radish dalda maggi noodles cheese shampoo mango apple coconut tengina tenginakayi kobbari", other: "ketchup sauce chips juice cake jam pickle chocolate jenu soya badam almond sweet brown spring oat condensed",
  "skip number": "am pm clock gante gantege people persons jana janakke days dina",
  skip: "please pls plees kindly hi hello hey sir madam anna akka bhai bro ri thank you ok the of some my me i we us would like could can is are if in on from at namage nange swalpa dayavittu dhanyavadagalu sari namaskara ya hale illi alli elli any try tata idre andre have has there oh so what which yen",
  "skip too": "today now evening morning last later ivattu ninna beligge madhyana ratri tingalu home hana cash upi udari number tomorrow naale before after o aaytu quantity full whole fresh red cooking good better adige adgi makkalu letter tell fast mean meant must than every du bit",
};

/** Set right before the text is cut into words: phrases that mean one thing, and words that a plain spelling would mix up. */
const FIRST: Array<[RegExp, string]> = [
  // The price ಬೆಲೆ sounds like the dal ಬೇಳೆ, the leaves ಸೊಪ್ಪು like the soap ಸೋಪು, a quarter ಕಾಲು like the seeds ಕಾಳು, a piece like fish, and sorry like "sari" (fine).
  [/ಬೆಲೆ[\p{L}\p{M}]*|\bbele\s+(?=y?esh?t|hel)/gu, " price "], [/ಸೊಪ್ಪು|soppu\b/g, " leaves "], [/(?<![\p{L}\p{M}])ಕಾಲು|\bkaa?lu?(?=\s*(?:k[gie]|l))/gu, " quarter "], [/ಪೀಸ್/g, " piece "], [/ಸಾರಿ/g, " sorry "], [/\u0cbc/g, ""],
  [/ಕೆ\. ?ಜಿ\.?|\bk\. ?g\b\.?/g, " kg "], [/[x×*]\s*(?=\d)|(?<=\d\s*)x\b/g, " "], [/['’](?:s|d|ll|m|re|ve)\b/g, ""], [/\b(?:then|if not)\b/g, ", "], [/\bany ?more\b|\b(?:up|shop)\b/g, " "], [/(?:₹|\brs\.?)\s*(\d+)/g, " $1 rs "], [/\b(?:(?:at|before|after) \d+(?::\d+)?|\d+:\d+)(?:\s*[ap]m\b)?/g, " "],
  [/\b(?:(?:do|does|did|is|are|ca|would)n['’]?t|won['’]?t|(?:do|will) not)\b/g, " not "], [/\b(?:(?<=everything |all )but|apart from|other than)\b/g, " except "], [/\band (?:a )?half\b/g, " andhalf "], [/\bhundred and\b/g, "hundred"],
  [/\bnot\s+(?:needed|required)\b/g, " beda "], [/\bis enough\b/g, " saaku "], [/\b(?:too (?:much|many)|jaa?sti(?= aa?[gy]))\b(?: aa?[gy]\w*)?|ಜಾಸ್ತಿ ಆ[\p{L}\p{M}]*/gu, ", "],
  [/\b(?=(?:black|bengal|green) gram|peanut butter|butter milk)(\w+) (\w+)/g, "$1$2"], [/\b(?:instead|in place) of\b|\brather than\b/g, " insteadof "], [/(\w[^.,;:!?\n]*) insteadof ([^.,;:!?\n]+)/g, " insteadof $2 add $1 "],
  [/\b(?:replace|change|swap|switch|exchange) ([^.,;!?\n]+?) (?:with|for|to|by)\b/g, " insteadof $1 add "], [/\b(?:take|leave) ([^.,;!?\n]*?)\b(?:out|off|away)\b/g, " remove $1 "], [/\bshould be\b/g, " make "],
  [/\bno (?=(?:make|add|give|send|put|keep)\b)/g, "no, "], [/\bhow (?:much|many)\b/g, " price "], [/\b(?:do you|have you|you) (?:have|got|sell|keep)\b|\bis there\b|\bin stock\b/g, " available "],
];
const wordsOf = (text: string): string[] =>
  FIRST.reduce((t, [from, to]) => t.replace(from, to), text.replace(/[¼½¾]/g, " $&").normalize("NFKC").toLowerCase())
    .replace(/[೦-೯]/g, (d) => String(d.charCodeAt(0) - 0x0ce6))
    .replace(/(?:(\d+)\s+)?(\d+)\s*[/\u2044]\s*([1-9]\d*)/g, (_, whole = 0, top, bottom) => ` ${Number(whole) + top / bottom} `)
    .match(/\d+(?:\.\d+)?|[\p{L}\p{M}\u200c\u200d]+|[,;.!?\n&+]/gu) ?? [];

/** The items with what one packet holds, in grams, pieces or bunches. A millilitre counts as a gram. */
const PACKETS = CATALOGUE.map((item) => {
  const [number, unit] = item.size.split(" ");
  return { ...item, of: Number(number) * (/kg|L/.test(unit) ? 1000 : 1), unit: /g|l/i.test(unit) ? "g" : unit };
});
type Packet = (typeof PACKETS)[number];

/** Every word with its meaning, and every word an item goes by: those of its names, except the "whole" of "clear the whole basket", and each name as one word. */
const KNOWN: Array<{ does?: string; item?: Packet; sounds: string[] }> = [
  ...Object.entries(WORDS).map(([does, words]) => ({ does, sounds: words.split(" ").map(plain) })),
  ...PACKETS.map((item) => {
    const names = [item.name, item.kn].map((n) => wordsOf(n).filter((w) => w !== "whole"));
    const words = [item.id, ...names.flat()].flatMap((w) => [w, ...(ALSO[w]?.split(" ") ?? [])]);
    return { item, sounds: [...words, ...names.map((n) => n.join(""))].map(plain) };
  }),
];

/** How much is asked for: a number of packets, a weight or a number of pieces, or only the big or the small size. */
interface Amount { count?: number; packed?: boolean; of?: number; unit?: string; pick?: string }
const given = ({ count, of, pick }: Amount) => (count ?? of ?? pick) !== undefined;
/** One word, or several that belong together. `does` is a key of WORDS, and `items` are those it can be a name of. */
interface Word { said: string; does: string; items: Packet[]; amount?: Amount; lacking?: boolean }

function look(said: string): Word {
  const found = closest(said, KNOWN);
  const does = found.find((k) => k.does)?.does ?? (plain(said) ? "" : /\d/.test(said) ? said : ",");
  const [, number, unit] = /([\d.]+) ?([a-z]*)$/.exec(does) ?? [];
  const holds = unit === "packet" ? { packed: true } : unit ? { of: Number(number), unit } : { count: Number(number) };
  const amount = number ? holds : /big|small/.test(does) ? { pick: does } : undefined;
  return { said, does: does.replace("more 1", "more"), items: found.flatMap((k) => k.item ?? []), amount, lacking: /lacking|other/.test(does) };
}

/** Verbs from weak to strong. Of two side by side, as in "want to remove" or "tegedu haaki", the stronger one counts. */
const VERBS = ["set", "add", "only", "swap", "not", "old", "drop", "ask"];
const verbOf = (w?: Word) => (w?.items.length ? undefined : VERBS.find((v) => v === w?.does.split(" ")[0]));
const stronger = (a: string, b: string) => (VERBS.indexOf(a) > VERBS.indexOf(b) ? a : b);
/** A word that is not known may be a thing the shop does not have. */
const isThing = (w: Word) => w.items.length > 0 || w.lacking || !w.does;
const products = (items: Packet[]) => new Set(items.map((i) => i.name)).size;

/** Takes a word into the one before it when the two belong together. */
function joins(last: Word, word: Word): boolean {
  const [first, second, a, b] = [verbOf(last), verbOf(word), last.amount, word.amount];
  if (first && second) {
    const verb = first === "not" && second === "drop" ? "set" : stronger(first, second);
    last.does = /last/.test(last.does + word.does) ? `${verb} last` : verb;
  } else if (a?.count !== undefined && !a.packed && b && !b.pick) {
    // "two and a half", "twenty five" and "two hundred fifty" add up, "three quarters", "half a", "two hundred" and "two kg" multiply.
    const [x, y] = [a.count, b.count ?? 0];
    const adds = word.does.startsWith("+") || (x >= 20 && x % 10 === 0 && y >= 1 && y < x);
    if (b.count === undefined) last.amount = b.of ? { of: Math.round(x * b.of), unit: b.unit } : { count: x, packed: true };
    else if (adds || x < 1 || y < 1 || (x < 10 && /^1000?$/.test(`${y}`))) a.count = adds ? x + y : x * y;
    else return false;
  } else if (isThing(last) && isThing(word)) {
    // The whole name counts for more than its words: ಸೋಪು ಬಾರ್ is not the dishwash bar, and "kari bevu" is one word written as two.
    const name = look(`${last.said}${word.said}`.replaceAll(" ", "")).items;
    const both = name.length ? name : last.items.filter((i) => word.items.includes(i));
    const general = products(word.items) > 1;
    const whole = last.said.includes(" ") && products(last.items) === 1;
    if (both.length) [last.items, last.lacking] = [both, false];
    // "sweet potato" and "olive oil" are not sold, though for the oil the shop can say which ones it has. After a whole name, as in "togri bele", the next thing begins.
    else if (!whole && (general || /other/.test(last.does + word.does))) [last.items, last.lacking] = [general ? word.items : [], true];
    // "fresh milk" is milk, and so is "milk fresh".
    else if (!last.items.length && !last.lacking) [last.items, last.lacking] = [word.items, word.lacking];
    else if (word.items.length || word.lacking) return false;
  } else return false;
  last.said += ` ${word.said}`;
  return true;
}

function read(message: string): Word[] {
  const words: Word[] = [];
  for (const said of wordsOf(message)) {
    const [word, last] = [look(said), words.at(-1)];
    // The number in "5 gantege" or "4 people" is not an amount of anything.
    if (word.does === "skip number" && last?.amount) words.pop();
    if ((!/^skip/.test(word.does) || word.items.length) && !(last && joins(last, word))) words.push(word);
  }
  return words;
}

/** Words that share a verb. `last` says that it came after them, and `gap` is what is in front: nothing, "and", a comma or the end of a sentence. */
interface Part { words: Word[]; verb: string; gap: number; last?: boolean; no?: boolean }

function divide(words: Word[]): Part[] {
  const parts: Part[] = [];
  let now: Part = { words: [], verb: "", gap: 3 };
  const next = (part: Partial<Part>, after = "") => {
    if (after) [now.verb, now.last] = [stronger(now.verb, after), true];
    const used = now.words.length > 0 || now.verb !== "";
    if (used) parts.push(now);
    now = { words: [], verb: "", no: !used && now.no, ...part, gap: Math.max(used ? 0 : now.gap, part.gap ?? 0) };
  };
  const isCut = (w?: Word) => !w || /^(,|no)$/.test(w.does) || verbOf(w) !== undefined;
  // Kannada verbs come after their things, and then so do the English ones among them: "milk cancel curd kodi".
  const behind = words.some((w) => /last/.test(w.does));
  words.forEach((word, i) => {
    const [{ does, said }, verb, start, end] = [word, verbOf(word), isCut(words[i - 1]), isCut(words[i + 1])];
    // After a break "alla", "beda" and "no" take back what was said: "alla mosaru kodi", "no 3 milk". Only "no milk" is about the milk.
    const denies = /^(no|ala|by?e?a?da)\b/.test(plain(said)) && (words[i + 1]?.amount || (parts.length > 0 && !/^no/.test(said)));
    if (does === ",") next({ gap: /[.!?\n]/.test(said) ? 3 : /[\p{L}&+]/u.test(said) ? 1 : 2 });
    else if (does === "no" || (start && (end ? verb === "not" : denies))) next({ gap: 2, no: true });
    else if (verb && !end && (start || !behind)) next({ verb });
    else if (verb) next({}, verb);
    else now.words.push(word);
    // A question without a verb ("any ghee?") asks whether the thing is there.
    const sentence = parts.slice(parts.findLastIndex((p) => p.gap === 3));
    if (said === "?" && !sentence.some((p) => p.verb || p.words.some((w) => w.amount))) sentence.forEach((p) => (p.verb = "ask"));
  });
  next({});
  /** Words without a verb take that of their neighbour: "add milk and curd", "haalu mattu mosaru beda", but not the curd in "2 curd, haalu beda". */
  const lend = (part: Part, owner: Part, gap: number) => {
    if (!owner.verb || part.verb || gap > 2) return;
    const own = part.words.some((w) => w.amount);
    const apart = /not|old|swap/.test(owner.verb) ? own || gap > 1 : own && gap > 1 && /drop|ask/.test(owner.verb);
    if (!apart) [part.verb, part.last] = [owner.verb, owner.last];
  };
  for (let i = 1; i < parts.length; i++) if (!parts[i - 1].last) lend(parts[i], parts[i - 1], parts[i].gap);
  for (let i = parts.length - 1; i > 0; i--) if (parts[i].last) lend(parts[i - 1], parts[i], parts[i].gap);
  return parts;
}

/** A thing with its amount and what to do. Without `said` it is only an amount or an "it". Something else comes in place of an `old` one. */
type Mention = Word & { amount: Amount; old?: string } & { [mark in "no" | "also" | "more" | "less" | "each" | "all" | "it"]?: boolean };
const mention = (amount: Amount, word?: Word): Mention => ({ said: "", does: "", items: [], ...word, amount });

function mentions({ words, verb, no }: Part): Mention[] {
  // In "milk 2 curd 1" an amount belongs to the thing before it, in "2 milk 1 curd" to the one after it.
  const behind = words.length > 0 && isThing(words[0]);
  const found: Mention[] = [];
  for (const word of behind ? words : words.toReversed()) {
    const before = found.at(-1);
    if (isThing(word)) found.push(mention((before?.said === "" && found.pop()?.amount) || {}, word));
    // The last amount counts: "from 2 to 4".
    else if (word.amount && before) before.amount = behind ? { ...before.amount, ...word.amount } : { ...word.amount, ...before.amount };
    else if (word.amount) found.push(mention(word.amount));
  }
  const marks = Object.fromEntries(words.filter((w) => !isThing(w)).map((w) => [w.does, true]));
  // An unknown word without an amount is no thing when there is something else to go by.
  const known = marks.it || marks.all || found.some((m) => m.items.length);
  const things = found.filter((m) => !m.said || m.items.length || m.lacking || !known || given(m.amount));
  if (!things.length) things.push(mention({}));
  if (!behind) things.reverse();
  // "milk or curd" is for the customer to choose.
  if (marks.or) things.splice(0, things.length, { ...things[0], items: things.flatMap((m) => m.items) });
  const to = words.some((w, i) => (w.does === "to" && words[i + 1]?.amount) || (w.does === "to last" && words[i - 1]?.amount) || (w.amount && /ake$/.test(plain(w.said))));
  return things.map((m, i) => {
    // "ondu saaku" and "milk 3 change madi" name the new number.
    const sets = (to && verb !== "ask" && (verb || m.said)) || verb === "only" || (verb === "swap" && given(m.amount));
    const old = !sets && /not|old|swap/.test(verb);
    const does = sets ? "set" : (old && !i) || (marks.less && verb !== "ask") ? "drop" : old || (marks.more && verb === "set") ? "add" : verb;
    const amount = marks.less && !given(m.amount) ? { count: 1 } : m.amount;
    // "Groundnut" is not taken for its oil.
    const items = m.items.filter((i) => !m.items.some((o) => i.name.startsWith(`${o.name} `)));
    return { ...m, ...marks, items, amount, does, old: old && !i ? verb : "", no: no && !i };
  });
}

/** Works out what each mention stands for: an "it", a bare amount, a change of mind, one thing in place of another. */
function settle(mentioned: Mention[], basket: Map<string, number>): Mention[] {
  const steps: Mention[] = [];
  const lines = PACKETS.filter((i) => basket.has(i.id));
  const isOrder = (m: Mention) => /^$|add|set/.test(m.does) && m.items.length > 0;
  // "everything except the milk", "only the milk, remove the rest"
  const all = mentioned.find((m) => m.all && !m.said && !m.old && /drop|ask/.test(m.does));
  const rest = lines.filter((i) => !mentioned.some((m) => (m.old || m.does === "set") && m.items.includes(i)));
  /** The amount of what was just taken back or replaced, for the thing that comes in its place. */
  let freed: Amount | undefined;
  /** What a "beda" alone took back. An amount after it is about the same thing: "atta 10 kg, beda, 5 kg saaku". */
  let gone: Mention | undefined;
  for (const m of mentioned) {
    // A word that is not known, without an amount or a verb, is a thing only beside others: "milk and wafers", but not "hegiddira".
    if (m.said && !m.lacking && !m.does && !given(m.amount) && !mentioned.some((o) => o.items.length)) continue;
    if (m.said) gone = undefined;
    const before = gone ?? steps.at(-1);
    const order = !gone && before && isOrder(before) ? before : undefined;
    if (!given(m.amount)) m.amount = { ...mentioned.find((o) => o.each)?.amount };
    if (m === all) steps.push(...(m.does === "ask" ? [{ ...m, said: "basket", items: lines }] : rest.map((i) => ({ ...m, said: i.name, items: [i] }))));
    if ((m.all && !m.said) || (all && m.old)) continue;
    if (!m.said && m.does !== "ask") {
      if (order && !m.more && !m.less) {
        // "about the bread, please remove it"
        if (!order.does && m.does && !given(order.amount)) [order.does, order.amount] = [m.does, m.amount];
        else if (m.does === "drop") [gone, freed] = [steps.pop(), order.amount];
        else order.amount = m.amount.of ? m.amount : { ...order.amount, ...m.amount };
        continue;
      }
      // An "it" or a bare amount is about what was named last, also when that is not sold, or the only thing in the basket. A "beda" alone is only a "no".
      if (before && (before.lacking || !before.items.length)) continue;
      if (!given(m.amount) ? !m.it || m.does !== "drop" : !m.does && before?.does === "ask") continue;
      [m.said, m.items] = before ? [before.said, before.items] : ["that", lines];
    }
    if (m.does === "drop") {
      const there = m.items.filter((i) => basket.has(i.id));
      const back = steps.findLast((o) => isOrder(o) && o.items.some((i) => m.items.includes(i)));
      if (back) steps.splice(steps.indexOf(back), 1);
      else steps.push(m);
      if (back || (m.old && there.length === 1)) freed = back?.amount ?? { count: basket.get(there[0].id) };
      continue;
    }
    if (m.does !== "ask") {
      if (m.no && !m.also && order && !freed) freed = steps.pop()?.amount;
      // "The big packet" is one, whatever was taken out.
      if (m.amount.count === undefined && m.amount.of === undefined && !m.amount.packed) m.amount = { ...freed, ...m.amount };
      freed = undefined;
    }
    steps.push(m);
  }
  return steps;
}

const label = (i: Packet) => `${i.name} (${i.size})`;
const either = (names: string[], word = "or") => names.join(", ").replace(/, ([^,]*)$/, ` ${word} $1`);

/** The one item that is meant and how many packets of it, or what the shop says when that is not clear or not there. */
function choose({ said, items, amount, does, more, old, lacking }: Mention, held: Map<string, number>): [Packet, number] | string {
  const there = items.filter((i) => held.get(i.id));
  if (!said || (old && !there.length)) return "";
  if (does === "drop" && !there.length) return `there is no ${products(items) === 1 ? items[0].name : said} in your basket`;
  if (!items.length || lacking) return `we do not have ${said}${items.length ? `, only ${either(items.map(label))}` : ""}`;
  const prices = `we have ${either(items.map((i) => `${label(i)} at ₹${i.price}`), "and")}`;
  const { count = 1, packed, of, unit = "", pick } = amount;
  const from = there.length && (/drop|set/.test(does) || more) ? there : items;
  const same = from.filter((i) => i.unit === unit);
  const fits = (same.length ? same : from).toSorted((a, b) => a.of - b.of);
  if (products(fits) > 1 || (fits.length > 1 && !pick && !of)) return does === "ask" ? prices : `which one would you like: ${either(fits.map(label))}?`;
  // The biggest size that gives the amount exactly needs the fewest packets.
  const item = fits.findLast((i) => pick === "big" || (of && of % i.of === 0)) ?? fits[0];
  // Without a number all of it goes out. In "the 5 kg atta" the weight only says which of the two sizes.
  if (does === "drop" && !amount.count && (!of || (of === item.of && items.length > 1))) return [item, held.get(item.id) ?? 0];
  // Money and the weight of a bunch cannot be turned into packets.
  if (/^(g|rs)$/.test(unit) && item.unit !== unit) return does === "ask" ? prices : `${prices}, how many would you like?`;
  // Eggs and fruit are counted one by one. Matches and incense are not, although they come in pieces as well.
  const single = !packed && amount.count && /^(eggs|banana|lemon)/.test(item.id);
  const many = of ? (item.unit === unit ? Math.ceil(count) * Math.ceil(of / item.of) : Math.ceil(count * of)) : Math.ceil(single ? count / item.of : count);
  return does !== "ask" ? [item, many] : many > 1 ? `${prices}, so ${many} are ₹${many * item.price}` : prices;
}

export function takeOrder(message: string, basket: Line[]): Outcome {
  const start = new Map(basket.map((l) => [l.item_id, l.quantity]));
  const held = new Map(start);
  const notes = settle(divide(read(message)).flatMap(mentions), start).map((m, i, steps): string => {
    if (m.said === "basket") return `your basket has ${either(m.items.map((p) => `${held.get(p.id)} x ${label(p)}`), "and") || "nothing"}, ₹${m.items.reduce((sum, p) => sum + p.price * (held.get(p.id) ?? 0), 0)} in all`;
    const chosen = choose(m, held);
    if (typeof chosen === "string") return chosen;
    // A thing stays until it is clear what comes in its place.
    const other = steps.find((s, j) => j > i && s.does !== "drop") ?? steps[i - 1];
    if (/old|swap/.test(m.old ?? "") && other && typeof choose(other, held) === "string") return "";
    const [item, many] = chosen;
    const had = held.get(item.id) ?? 0;
    const left = m.does === "drop" ? had - many : m.does === "set" ? (given(m.amount) ? many : had || start.get(item.id) || 1) : had + many;
    held.set(item.id, Math.max(left, 0));
    return left > 0 ? `${label(item)}: ${left} in your basket` : `${label(item)} taken out`;
  });
  const same = [...held].every(([id, quantity]) => quantity === (start.get(id) ?? 0));
  const text = notes.filter(Boolean).join("; ") || "tell me what you would like";
  const reply = `${text[0].toUpperCase()}${text.slice(1)}${text.endsWith("?") ? "" : "."}`;
  return same ? { reply } : { basket: [...held].flatMap(([item_id, quantity]) => (quantity ? [{ item_id, quantity }] : [])), reply };
}
