import { toolUse } from "./tool-use";
import type { Suite } from "./types";

export { toolUse };

const ONE_LINE = "Answer with the answer only, on one line, with no explanation.";

export const basics: Suite = {
  id: "basics",
  name: "Basics",
  description: "Short questions with one right answer: facts, arithmetic, dates and pulling fields out of text.",
  language: "English",
  system: ONE_LINE,
  cases: [
    { kind: "text", id: "capital-karnataka", input: "What is the capital of Karnataka?", check: { type: "any_of", values: ["Bengaluru", "Bangalore"] }, sample: "Bengaluru" },
    { kind: "text", id: "sum", input: "What is 17 + 26?", check: { type: "exact", value: "43" }, sample: "43" },
    { kind: "text", id: "product", input: "What is 12 times 12?", check: { type: "exact", value: "144" }, sample: "144" },
    { kind: "text", id: "percent", input: "What is 15% of 200?", check: { type: "exact", value: "30" }, sample: "30" },
    { kind: "text", id: "leap", input: "How many days does February have in the year 2028?", check: { type: "exact", value: "29" }, sample: "29" },
    { kind: "text", id: "weekday", input: "If today is Friday, what day is it three days from now?", check: { type: "exact", value: "Monday" }, sample: "Monday" },
    { kind: "text", id: "reverse", input: "Write the word 'stream' backwards.", check: { type: "exact", value: "maerts" }, sample: "maerts" },
    { kind: "text", id: "count-letters", input: "How many times does the letter 'a' appear in 'banana'?", check: { type: "exact", value: "3" }, sample: "3" },
    { kind: "text", id: "iso-date", input: "Write 5 March 2027 as an ISO 8601 date.", check: { type: "regex", pattern: "^\\s*2027-03-05\\s*$" }, sample: "2027-03-05" },
    { kind: "text", id: "unit", input: "How many metres are in 2.5 kilometres?", check: { type: "regex", pattern: "^\\s*2[,]?500(\\s*(m|metres|meters))?\\.?\\s*$" }, sample: "2500" },
    {
      kind: "text",
      id: "extract-json",
      input: 'Return JSON with keys "name" and "age" for this sentence: "Meera is 34 and lives in Hospet."',
      check: { type: "json", value: { name: "Meera", age: 34 } },
      sample: '{"name": "Meera", "age": 34}',
    },
    {
      kind: "text",
      id: "extract-list",
      input: 'Return a JSON array of the fruits in this sentence, in the order they appear: "She bought mangoes, then bananas, then guavas."',
      check: { type: "json", value: ["mangoes", "bananas", "guavas"] },
      sample: '["mangoes", "bananas", "guavas"]',
    },
    { kind: "text", id: "odd-one", input: "Which of these is not a prime number: 11, 13, 15, 17?", check: { type: "exact", value: "15" }, sample: "15" },
    { kind: "text", id: "sort", input: "Sort these numbers from smallest to largest, separated by commas: 9, 2, 14, 5.", check: { type: "regex", pattern: "^\\s*2\\s*,\\s*5\\s*,\\s*9\\s*,\\s*14\\s*\\.?\\s*$" }, sample: "2, 5, 9, 14" },
    { kind: "text", id: "negation", input: "A shop is open every day except Sunday. Is it open on Sunday? Answer yes or no.", check: { type: "exact", value: "no" }, sample: "No" },
  ],
};

export const BUILTIN_SUITES: Suite[] = [basics, toolUse];
