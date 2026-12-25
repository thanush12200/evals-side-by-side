// Takes the messages from a filled-in sheet into the Kannada order test.
//   npm run orders -- path/to/orders.txt
import { readFileSync, writeFileSync } from "node:fs";
import { readSheet } from "@/suites/kannada/sheet";

const [path] = process.argv.slice(2);
if (!path) throw new Error("Give the path of the filled-in sheet.");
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
  console.log(`Saved ${Object.keys(messages).length} orders.`);
}
