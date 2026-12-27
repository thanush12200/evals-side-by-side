// Stands between the recorder and the server and writes down what passes, thoughts included, so that an answer can be
// traced back to what the model really wrote. Only for the time of trying things out.
import { appendFileSync } from "node:fs";
import { createServer, request } from "node:http";

/** An answer that came in many pieces, as one. */
function whole(text) {
  const all = { text: "", thoughts: "", calls: [] };
  for (const line of text.split("\n")) {
    const data = line.replace(/^data:\s*/, "").trim();
    if (!data.startsWith("{")) continue;
    const chunk = JSON.parse(data);
    if (chunk.error) all.error = chunk.error;
    if (chunk.timings) all.timings = chunk.timings;
    const { delta = {}, finish_reason: finish } = chunk.choices?.[0] ?? {};
    if (finish) all.finish = finish;
    all.text += delta.content ?? "";
    all.thoughts += delta.reasoning_content ?? "";
    for (const c of delta.tool_calls ?? []) {
      all.calls[c.index] ??= { id: c.id, name: "", arguments: "" };
      all.calls[c.index].name += c.function?.name ?? "";
      all.calls[c.index].arguments += c.function?.arguments ?? "";
    }
  }
  return all;
}

createServer((req, res) => {
  const asked = [];
  req.on("data", (piece) => asked.push(piece));
  req.on("end", () => {
    const at = new Date().toISOString();
    const body = Buffer.concat(asked);
    const up = request({ host: "127.0.0.1", port: 8081, path: req.url, method: req.method, headers: req.headers }, (answer) => {
      res.writeHead(answer.statusCode, answer.headers);
      const got = [];
      answer.on("data", (piece) => {
        got.push(piece);
        res.write(piece);
      });
      answer.on("end", () => {
        res.end();
        if (req.method === "POST") appendFileSync("wire.jsonl", `${JSON.stringify({ at, status: answer.statusCode, messages: JSON.parse(body).messages.slice(1), ...whole(Buffer.concat(got).toString()) })}\n`);
      });
    });
    up.on("error", () => res.destroy());
    up.end(body);
  });
}).listen(8080, "127.0.0.1");
