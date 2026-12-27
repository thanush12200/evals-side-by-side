#!/usr/bin/env bash
# Runs the real steps of record.yml while something goes wrong. Only for the time of working on this branch.
tmp=.record/try
mkdir -p $tmp
step() { yq -r ".jobs.open.steps[] | select(.name == \"$1\") | .run" .github/workflows/record.yml; }
step "Load llama.cpp and the model" > $tmp/load.sh
step "Start the server" > $tmp/start.sh
sum() { sha256sum < "$1" | cut -d' ' -f1; }
left() { find .record/parts public/runs -name '*.json' | sort | while read -r f; do echo "   $f holds $(jq '[.models[].rounds[] | length] | add' "$f") answers"; done; }

case "$1" in
downloads)
  mkdir -p $tmp/llama-x
  echo program > $tmp/llama-x/llama-server
  tar czf $tmp/server.tar.gz -C $tmp llama-x
  head -c 5000000 /dev/zero > $tmp/model.gguf
  cat > $tmp/files.mjs <<'JS'
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
const [server, model] = ["server.tar.gz", "model.gguf"].map((name) => readFileSync(`.record/try/${name}`));
const once = new Set();
createServer((req, res) => {
  if (req.url === "/server") return res.end(server);
  if (req.url === "/gone") return res.writeHead(404).end("Not found");
  if (req.url !== "/model" && !once.has(req.url)) {
    once.add(req.url);
    res.writeHead(200, { "content-length": model.length });
    return res.write(model.subarray(0, 2_000_000), () => req.url === "/breaks" && setTimeout(() => req.socket.destroy(), 500));
  }
  res.end(model);
}).listen(9000);
JS
  node $tmp/files.mjs &
  files=$!
  sleep 2
  server=$(sum $tmp/server.tar.gz)
  model=$(sum $tmp/model.gguf)
  try() {
    local from=$SECONDS
    HOME=$(mktemp -d) SERVER_URL=http://127.0.0.1:9000/server MODEL_URL="http://127.0.0.1:9000/$3" SERVER_SHA256=$4 MODEL_SHA256=$5 bash -e "$2" > $tmp/out 2>&1
    echo "== $1: exit $? after $((SECONDS - from)) s"
    tail -n 5 $tmp/out | sed 's/^/   /'
  }
  try "all is well" $tmp/load.sh model "$server" "$model"
  try "the model has another checksum" $tmp/load.sh model "$server" "$(echo other | sha256sum | cut -d' ' -f1)"
  try "the server has no checksum" $tmp/load.sh model "" "$model"
  sed 's/ --strict//' $tmp/load.sh > $tmp/load-before.sh
  try "the server has no checksum, and the step is the one from before" $tmp/load-before.sh model "" "$model"
  try "the file is gone" $tmp/load.sh gone "$server" "$model"
  try "the download breaks off once" $tmp/load.sh breaks "$server" "$model"
  try "the download stands still once" $tmp/load.sh stands-still "$server" "$model"
  kill $files
  ;;
server)
  rm -rf public/runs .record/parts
  job=$(node .record/record.mjs todo | jq -c '.[] | select(.id == "minicpm5-2b")')
  get() { jq -r "$1" <<< "$job"; }
  MODEL=$(get .id) MODEL_URL=$(get .url) MODEL_SHA256=$(get .sha256) MODEL_OPTIONS=$(get .options) SERVER_URL=$(get .server.url) SERVER_SHA256=$(get .server.sha256)
  export MODEL MODEL_URL MODEL_SHA256 MODEL_OPTIONS SERVER_URL SERVER_SHA256
  from=$SECONDS
  bash -e $tmp/load.sh
  echo "== the real files: exit $? after $((SECONDS - from)) s"

  bad=$(mktemp -d)
  mkdir -p "$bad/files"
  ln -s ~/files/server "$bad/files/server"
  head -c 5000000 /dev/zero > "$bad/files/model.gguf"
  from=$SECONDS
  HOME=$bad bash -e $tmp/start.sh > $tmp/out 2>&1
  echo "== a file that is no model: exit $? after $((SECONDS - from)) s"
  tail -n 2 server.log | cut -c1-200 | sed 's/^/   /'

  bash -e $tmp/start.sh
  echo "== the server starts: exit $?"
  (
    sleep 100
    echo "-- the server is killed now"
    kill -9 "$(cat server.pid)"
  ) &
  from=$SECONDS
  bash -e -c 'exec node .record/record.mjs open minicpm5-2b'
  echo "== the server dies halfway: exit $? after $((SECONDS - from)) s"
  left
  node .record/record.mjs collect
  echo "== the last job puts it together: exit $?"
  left
  echo "== still to do: $(node .record/record.mjs todo | jq -c 'map(.id)')"
  rm -rf .record/parts
  bash -e $tmp/start.sh
  echo "== the server starts again: exit $?"
  ;;
left)
  left
  node .record/record.mjs collect
  echo "== the last job puts it together: exit $?"
  left
  ;;
esac
exit 0
