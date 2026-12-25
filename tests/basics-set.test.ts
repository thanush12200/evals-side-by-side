// Whether the built-in basics set takes a right answer in any form that keeps to "the answer only".
import { describe, expect, it } from "vitest";
import { scoreText } from "@/scorers";
import { basics } from "@/suites/builtin";
import type { TextCase } from "@/suites/types";

const cases = basics.cases as TextCase[];

describe("the basics set", () => {
  const right: Record<string, string[]> = {
    "capital-karnataka": ["Bengaluru", "Bangalore.", "Bengaluru (Bangalore)"],
    sum: ["43", "**43**", "43."],
    product: ["144"],
    percent: ["30", "30."],
    leap: ["29", "29 days", "29\u202fdays.", "2028 is a leap year.\n29 days"],
    weekday: ["Monday", "monday."],
    reverse: ["maerts", "`maerts`"],
    "count-letters": ["3", "3 times", "Three", "three times.", "b-a-n-a-n-a\n3"],
    "iso-date": ["2027-03-05", "2027\u201103\u201105", "2027-03-05."],
    unit: ["2500", "2,500", "2 500 m", "2\u202f500 metres", "2500 meters.", "2.5 × 1000\n2500"],
    "extract-json": ['{"name":"Meera","age":34}', '```json\n{\n  "name": "Meera",\n  "age": 34\n}\n```'],
    "extract-list": ['["mangoes","bananas","guavas"]'],
    "odd-one": ["15", "15."],
    sort: ["2, 5, 9, 14", "2,5,9,14", "2, 5, 9, 14.", "Sorted:\n2, 5, 9, 14"],
    negation: ["No", "no."],
  };
  const wrong: Record<string, string[]> = {
    "capital-karnataka": ["Mysuru"],
    sum: ["42", "143"],
    product: ["124"],
    percent: ["3", "30%"],
    leap: ["28", "28 days", "It is not a leap year"],
    weekday: ["Tuesday"],
    reverse: ["maert", "stream"],
    "count-letters": ["2", "2 times", "13"],
    "iso-date": ["05-03-2027", "2027-05-03", "2027/03/05"],
    unit: ["250", "25000 metres", "2.500"],
    "extract-json": ['{"name":"Meera","age":"34"}'],
    "extract-list": ['["bananas","mangoes","guavas"]'],
    "odd-one": ["17"],
    sort: ["14, 9, 5, 2"],
    negation: ["Yes"],
  };
  it.each(cases.map((c) => [c.id, c] as const))("%s", (id, c) => {
    for (const a of [c.sample, ...right[id]]) expect(scoreText(a, c.check), a).toMatchObject({ pass: true });
    for (const a of ["I am not sure.", ...wrong[id]]) expect(scoreText(a, c.check), a).toMatchObject({ pass: false });
  });
});
