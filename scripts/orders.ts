// The sheet that the Kannada orders are written on.
//   npm run --silent orders > orders.txt   an empty sheet
//   npm run orders -- orders.txt           takes the messages from a filled-in sheet into the test
import { readFileSync, writeFileSync } from "node:fs";
import { runRules } from "@/runner/rules";
import { ordersIn } from "@/suites/kannada";
import { blankSheet, readSheet } from "@/suites/kannada/sheet";

const [path] = process.argv.slice(2);
if (path) take(path);
else process.stdout.write(blankSheet());

function take(path: string) {
  const { messages, missing, problems, remarks } = readSheet(readFileSync(path, "utf8"));
  const list = (title: string, lines: string[]) => lines.length && console.log(`${title}\n${lines.map((l) => `  ${l}`).join("\n")}\n`);
  list("Remarks:", remarks);
  list("Still to write:", missing);
  list("To look at:", problems);
  if (missing.length || problems.length) {
    console.log("Nothing was saved.");
    process.exitCode = 1;
  } else {
    writeFileSync("src/suites/kannada/messages.json", `${JSON.stringify(messages, null, 2)}\n`);
    console.log(`Saved ${Object.keys(messages).length} orders. The plain rules, which models have to beat, get this many right:`);
    for (const suite of ordersIn(messages)) console.log(`  ${suite.name}: ${runRules(suite).filter((s) => s.pass).length} of ${suite.cases.length}`);
  }
}
