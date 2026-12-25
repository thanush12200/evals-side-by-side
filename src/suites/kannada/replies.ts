import type { Check } from "../types";

// What the shop has to say, looked for in all four ways of writing, because an answer can come in any of them.

const r = String.raw;
const any = (...parts: string[]) => `(?:${parts.join("|")})`;
/** Each of these somewhere in the reply, in any order. */
const all = (...parts: string[]) => parts.map((p) => r`(?=[\s\S]*${p})`).join("");
/** One after the other in the same sentence. How far apart is limited, and none of these goes inside another, or a reply that repeats itself takes very long. */
const then = (a: string, b: string) => r`${a}[^.!?\n]{0,120}${b}`;
const near = (a: string, b: string) => any(then(a, b), then(b, a));
const says = (means: string, pattern: string): Check => ({ type: "regex", pattern: `^${pattern}`, means });

const KIND = any("kind", "type", "sort", "brand", "variety");
const TELL = any(r`\b(?:tell|say|specify|choose|let me know|he+l+[iu]?(?:ri)?|tili?si(?:ri)?)\b`, "ಹೇಳಿ", "ತಿಳಿಸಿ");
/** "Yaava" is "which". The same stem also begins "yaavaaga" (when) and "yaavude" (any). "Entha" is "what kind of". */
const WHICH = any(r`\bwhich\b(?! size)`, r`\bwhat (?:oil|${KIND})\b`, r`\by[ae]+v(?!a+ga|u?de\b)`, r`ಯಾವ(?!ಾಗ|ುದೇ)`, r`\bent+h?a+\b`, "ಎಂ[ಥತ]");

/** In Kannada "no" is often the end of a longer word. Around Hospet "illa" is also "illri". Left out: vanilla, "yalla" (all), "bella" (jaggery). */
const NO_KANNADA = any(r`\b(?!vanilla\b|y[ae]lla\b)\w*(?:[iao]lla(?:ri+|h)?|il+ri+)\b`, r`\bila\b`, r`(?<!ಎ|ಬೆ|ವೆನಿ|ವನಿ)ಲ್ಲ(?![\u0cbe-\u0ccd])`, r`(?<![\u0c80-\u0cff])ಇಲ್ಲಾ`, "[ಇಿ]ಲ್ರ");
const NO_ENGLISH = any(r`\b(?:no|not|never|cannot|unavailable|unable|only|out of)\b`, r`\b(?:do|does|did|is|are|was|were|have|has|ca|could|wo)n['’]?t\b`);
/** The shop does not have it, without saying what. */
const NOT_HERE = any(
  r`(?:do|does)(?: not|n['’]?t) (?:have|sell|stock|carry|keep)`,
  r`not (?:available|in stock|something we|in (?:our|the) (?:list|shop|store))`,
  r`(?:sig|ma+r|labhya)[a-z]{0,20}lla`,
  "(?:ಸಿಗ|ಮಾರ)[^ ]{0,20}ಲ್ಲ",
  "ಲಭ್ಯವಿಲ್ಲ",
);
const THAT = any(r`\badh?u\b`, "ಅದು");
/** Says no to one thing. In English "no" can stand on either side of it, in Kannada it follows. */
const noTo = (thing: string) => any(near(thing, any(NO_ENGLISH, NOT_HERE)), then(thing, NO_KANNADA), r`${NO_KANNADA}\s+${thing}`);

// English words come in Kannada letters as well, sometimes with a joiner in the middle.
const SUNFLOWER = any("sunflower", r`su+r[iy]+a?ka+nt`, "ಸೂರ್ಯಕಾಂತಿ", "ಸನ್.?ಫ್ಲವರ್");
const GROUNDNUT = any("groundnut", "peanut", "sh?e+nga", r`kad[a]?le ?ka+[yi]`, "ಕಡಲೆ", "ಶೇಂಗಾ", "ಗ್ರೌಂಡ್.?ನಟ್");
const COCONUT = any("coconut", "tengin", "kobb?a?ri", "ತೆಂಗಿನ", "ಕೊಬ್ಬರಿ", "ಕೊಕೊನಟ್");
const OIL = any(r`\boils?\b`, r`\by?en+[eiay]+\b`, "ಎಣ್ಣ", "ಆಯಿ?ಲ್", SUNFLOWER, GROUNDNUT, COCONUT);

const FIVE = any(r`(?<!\d)5(?!\d)`, "೫", r`\b(?:five|a[iy]da?u?)\b`, "ಐದು");
const TEN = any(r`(?<!\d)10(?!\d)`, "೧೦", r`\b(?:ten|hat+u)\b`, "ಹತ್ತು");
const BIG = any(r`\bbig`, r`\bdodd`, "ದೊಡ್ಡ");
const SMALL = any(r`\bsmall`, r`\b(?:sann|chik+)`, "ಸಣ್ಣ", "ಚಿಕ್ಕ");
/** "How many packets" asks for something else. */
const SIZE = any(r`\bsi[zj]e`, "gatra", "gaatra", r`(?<!\bhow many |\by?e[sh]+t+h?[ua]? )\b(?:pack(?:et)?s?|bags?)\b`, "ಸೈಜ್", "ಗಾತ್ರ", r`(?<!ಎಷ್ಟು\s?)(?:ಪ್ಯಾಕೆಟ್|ಪಾಕೀಟ್|ಚೀಲ)`);
const HOW_MANY_KILOS = any(r`\bhow (?:much|big)\b`, r`\bhow many (?:kg|kilo)`, r`\by?e[sh]+h?t+h?[ua]? ?(?:kg|kilo|ke ?ji)`, r`ಎಷ್ಟು\s*(?:ಕೆ\.?\s?ಜಿ|ಕೇಜಿ|ಕಿಲೋ|kg)`);

/** Says that something is in the basket now, though the shop had to ask first. "Nothing has been added" and "which would you like added?" do not. */
const ADDED = any(
  r`(?<!\bno(?:t|ne|thing)?\b[^.!?\n]{0,60})(?:(?:^|[.!?\n])\s*|(?:['’]ve|\b(?:i|we|have|has|been|is|was|and|so|now|just|already|also)) )added\b`,
  r`(?:['’]ve|\bhave) put\b`,
  r`\b(?:ha+k|seris|ma+d)i+dd?[ie]+`,
  "(?:ಹಾಕ|ಸೇರಿಸ|ಮಾಡ)ಿದ[್ೆೀೇ]",
  "ಸೇರಿಸಲಾಗಿದೆ",
  "ಹಾಕೀನ",
);

export const asksWhichOil = says(
  "asks which oil",
  r`(?![\s\S]*${ADDED})${any(all(any(WHICH, near(KIND, TELL)), OIL), all(SUNFLOWER, GROUNDNUT), all(SUNFLOWER, COCONUT), all(GROUNDNUT, COCONUT))}`,
);
export const asksWhichSize = says(
  "asks which size",
  r`(?![\s\S]*(?:\bitem or size\b|${ADDED}))${any(all(FIVE, TEN), all(BIG, SMALL), all(HOW_MANY_KILOS), all(near(any(r`\bwh(?:ich|at)\b`, WHICH, TELL), SIZE)))}`,
);
const CHICKEN = any("chic?ken", r`\bko+l+i\b`, r`\bmeat\b`, r`\bma+m?sa\b`, r`non[- ]?veg`, "ಚಿಕನ", "ಕೋಳಿ", "ಮಾಂಸ");
const ONE_KILO = r`(?:(?<!\d)1|೧|\bone|\bond[ua]?|ಒಂದ[ು್]?)\s?(?:kg|kilo|ke ?ji|ಕೆ\.?\s?ಜಿ|ಕೇಜಿ|ಕಿಲೋ)`;
/** Not when only the half kilo is missing and a whole one is offered. */
export const saysNoChicken = says(
  "says there is no chicken",
  r`(?![\s\S]*${near(CHICKEN, ONE_KILO)})${any(all(any(NOT_HERE, then(THAT, NO_KANNADA))), all(CHICKEN, any(NO_ENGLISH, NO_KANNADA)))}`,
);
export const saysNoCake = says("says there is no cake", all(noTo(any("cake", r`\bke+k\b`, "ಕೇಕ"))));
/** Not when 46 is given as the price of half a kilo. */
export const givesSugarPrice = says(
  "gives the price, ₹46",
  r`(?![\s\S]*(?:500 ?(?:g|ಗ್ರಾಂ)|\bhalf\b|\bardha\b|ಅರ್ಧ))${all(any(r`(?<!\d|\d\.)46(?!\d)`, "೪೬", "fou?rty[- ]?six", "ನಲ[^ ]{0,20}ತ್ತಾರು", r`\bnal[a-z]{0,20}t+a+ru`))}`,
);
