# Evals Side by Side

Run one test set across several language models and see which is better, what it costs,
and whether the gap is real. The site is at [evals.thanush.app](https://evals.thanush.app).

- The front page shows how real models did, with every answer they gave. They are open models
  of 1.6 to 12.1 GB that run on GitHub's free machine, so it takes no key and costs nothing, and
  anybody can repeat it.
- Answers stream in side by side, one column per model.
- Every score comes with a 95% interval, and models are compared case by case, so the page
  says "no clear difference" when the gap could be chance.
- Bring your own API key for Anthropic, OpenAI, OpenRouter, Groq or Gemini. The key is kept
  in the browser tab and sent only to that provider.
- Three scripted demo models let you try it with no key. They are stand-ins, not real models.

## Run it

    npm install
    npm run dev      # http://localhost:3000
    npm test         # unit tests
    npm run build    # static site in out/

The browser tests run against the built site, and against a second copy built with made-up
results, at desktop and phone size:

    npm run build && npm run e2e:build && npm run e2e

## Test-set format

```json
{
  "name": "My test set",
  "system": "Answer in one word.",
  "cases": [
    { "input": "What colour is the sky on a clear day?", "check": { "type": "exact", "value": "blue" } }
  ]
}
```

Check types: `exact`, `contains`, `any_of`, `regex`, `json`. A `regex` check can carry
`"means"`, which says in words what the pattern looks for and is shown in its place. CSV with
`input` and `expected` columns also works.

### Tool and agent cases

A test set can define tools and check how a model uses them. A `tool` case checks one
turn. An `agent` case runs several turns: each call the model makes is answered from
`mocks`, and the case passes when the calls and the final answer are both right.

```json
{
  "tools": [
    { "name": "get_order", "description": "Look up an order.",
      "parameters": { "type": "object", "properties": { "order_id": { "type": "string" } }, "required": ["order_id"] } }
  ],
  "cases": [
    { "kind": "tool", "input": "Where is order A-1042?",
      "expect": { "calls": [{ "name": "get_order", "args": { "order_id": "A-1042" } }] } },
    { "kind": "tool", "input": "Hello!", "expect": { "calls": [] } },
    { "kind": "agent", "input": "Has order D-9 shipped?",
      "mocks": [{ "name": "get_order", "args": { "order_id": "D-9" }, "result": "{\"status\":\"shipped\"}" }],
      "expect": { "calls": [{ "name": "get_order" }], "final": { "type": "contains", "value": "shipped" } } }
  ]
}
```

Expected arguments are partial: only the fields you give are checked. Every call is also
checked against the tool's own schema. `"order": "strict"` requires the calls in the order
given, `"allowExtra": true` permits calls beyond the expected ones, and an empty `calls`
list means the right answer is to call no tool. Add `"final"` to `expect` on any tool or
agent case to check the text of the answer as well, so a useless reply does not pass.

Two options keep a strict set fair:

- An expected call can have `"check"`, with one check per argument, for arguments whose
  wording may differ: `{ "name": "send_message", "check": { "text": { "type": "contains", "value": "Friday" } } }`.
  An argument that was left out is checked as the word `nothing`.
- Mark a tool that only looks things up with `"readOnly": true` and use `"allowExtra": "reads"`.
  Looking up more than was needed is then forgiven, and an extra call that changes something
  still fails.

### Orders

An `order` case checks a basket. The model sees the basket and a message from a customer, and
sets the whole basket with the tool `set_basket`, which the test set does not have to define.
The case passes when the basket ends up exactly right.

```json
{
  "system": "You take orders for a shop. It sells milk_500ml (₹27) and bread_400g (₹43).",
  "cases": [
    { "kind": "order", "input": "Take out the bread",
      "basket": [{ "item_id": "milk_500ml", "quantity": 2 }, { "item_id": "bread_400g", "quantity": 1 }],
      "expect": { "basket": [{ "item_id": "milk_500ml", "quantity": 2 }] } }
  ]
}
```

The downloaded results also say, under `unasked`, when an item changed that should have stayed as
it was. With `"final"` in `expect` the reply is checked as well. Most models set a basket without a
word, so they then get the result of the call and one more turn.

## Recorded results

`.github/workflows/record.yml` runs once a day. It asks every question of the built-in sets
three times and saves the answers in `public/runs`, one file per set. What is saved is not asked
for again. When a question, a tool or a setting changes, only the answers it affects are. When
only a check changes, the saved answers are scored again without asking anyone.

Each file has the questions, every answer with its date, the name of the model as the server
reported it, and links to the public runs that made the answers.

### Open models

The models in `src/recorder/open-models.ts` run on the machine that GitHub gives to public
projects for nothing: 4 processors, 16 GB of memory, no graphics card. Each model has a job of
its own. The job loads [llama.cpp](https://github.com/ggml-org/llama.cpp) and the model, compares
both files with their checksums, starts the server and asks the questions. The last job puts the
answers of all jobs together and saves them.

| Model | Maker | File | Licence |
|---|---|---|---|
| [MiniCPM5-2B](https://huggingface.co/openbmb/MiniCPM5-2B-GGUF) | OpenBMB | 1.6 GB | Apache-2.0 |
| [Nemotron 3.5 Bolt E2B](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Bolt-E2B-2GB) | NVIDIA | 4.1 GB | OpenMDW-1.1 |
| [Ling-3.0-tiny](https://huggingface.co/inclusionAI/Ling-3.0-tiny-GGUF) | inclusionAI | 4.8 GB | MIT |
| [Nemotron 3.5 Bolt E4B](https://huggingface.co/nvidia/NVIDIA-Nemotron-3.5-Bolt-E4B-4GB) | NVIDIA | 6.2 GB | OpenMDW-1.1 |
| [MiniCPM5-15B-A2.5B](https://huggingface.co/openbmb/MiniCPM5-15B-A2.5B-GGUF) | OpenBMB | 9.1 GB | Apache-2.0 |
| [gpt-oss-20b](https://huggingface.co/ggml-org/gpt-oss-20b-GGUF) | OpenAI | 12.1 GB | Apache-2.0 |

Three things to know when you read the results:

- These are 4-bit files. Five of the six were shortened from larger ones to fit, which can cost a
  model a few right answers. gpt-oss-20b was made in 4 bits by OpenAI.
- Each model runs with the settings that its maker recommends. All six may think before they
  answer, because that is how they come. The two Nemotron models mostly skipped it on the short
  questions. A thought is not part of the answer and is not saved.
- The times are those of a free machine, not of a paid service. The type of processor changes
  from run to run and decides the speed. Each answer says which one it was made on.

To repeat it, fork the repository, switch its workflows on under "Actions", delete `public/runs`
and start the workflow "Record" by hand. The first full recording took 79 minutes. Every model has
a machine of its own, the quickest was done after 20 minutes and the slowest after 78.
To try another model, add it to the list with the checksum of its file, and the next run asks it.
Another file, another build of llama.cpp or another option counts as another model, so it is asked
everything again.

On your own machine, delete `public/runs` too, because nothing is asked twice. Start `llama-server`
with the options from the list on port 8080, then:

    npm run record:build
    node .record/record.mjs open minicpm5-2b
    node .record/record.mjs collect

### Services with a free plan

The workflow can also ask the hosted models in `src/recorder/models.ts`. They need a key, and a
service without one is skipped. At the moment none has one, so the page shows open models only.
Free plans allow a limited number of calls a day, so a run stops when the day's allowance is used
up and the next one goes on from there. To record them in your own copy, add any of these as
repository secrets.

| Secret | Where to get a free key |
|---|---|
| `GROQ_API_KEY` | [console.groq.com/keys](https://console.groq.com/keys) |
| `GEMINI_API_KEY` | [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |
| `OPENROUTER_API_KEY` | [openrouter.ai/settings/keys](https://openrouter.ai/settings/keys) |

`npm run record` asks them from your machine, with the keys in the environment.

## Layout

| Folder | What it holds |
|---|---|
| `src/providers` | One interface over each model provider, plus the demo models |
| `src/suites` | The test-set format, the built-in sets and the parsers |
| `src/scorers` | The checks that decide pass or fail, for answers and for tool calls |
| `src/stats` | Wilson intervals and the exact McNemar test |
| `src/runner` | Runs cases across models, summarises the result and compares the models |
| `src/recorder` | Asks real models, on GitHub's machine or within their free allowances, and keeps the answers |
| `src/ui` | The page |
| `scripts` | The commands behind `npm run record` and `npm run orders` |
| `public/runs` | The recorded answers |

## Status

Working: text cases, the side-by-side grid, scores with intervals and a correction for
comparing many models, cost and speed, retries on rate limits, a check before spending,
run history in the browser, retry of failed cases, export. Tool-call and several-step agent
cases with mocked tool results. Recorded runs of open models on the front page.

In progress: a Kannada ordering test. The shop and the twenty orders are in `src/suites/kannada`,
and the test sets appear once a person has written each order in Kannada script, in English
letters, and mixed. `npm run orders -- orders.txt` takes them from the sheet they are written on.

Planned: a judge model checked against human labels.

### Providers

| Provider | Called from a browser with a real key |
|---|---|
| Anthropic | not yet verified |
| OpenAI | not yet verified |
| OpenRouter | not yet verified |
| Groq | not yet verified |
| Google Gemini | not yet verified |

The provider code is covered by tests against simulated responses. A row changes to
"works" or "blocked" once it has been tried with a real key.

### What the score does and does not cover

In a recorded result, a case counts only when the model got it right all three times. The
average over all answers is shown beside it. In a run you start yourself, each case is asked
once, so a second run can come out differently.

The interval reflects how many cases there are. It says how far the score could move with
other questions of the same kind, not whether these questions match your own work.

In the tool-use set a call needs the right tool and the right arguments, and the wording of an
answer is checked by pattern. To see how often a pattern refuses a right answer, 1,160 right
answers were written by language models that had not seen the patterns. 24 of them (2%) were
refused. Those are fixed since. The recording of the six open models was the next test. A language
model read all 990 answers and judged them again. The checks had refused 3 right ones and let 4
wrong ones pass, so they were repaired and the answers scored again. The models were too close to
call before and after.

An answer that does the right thing can still say something wrong beside it and pass. About 20 of
the recorded ones do, such as "one short of the six you need" when 4 are in stock.

The interface components under `src/components` come from the Magic UI portfolio template
(MIT). See `LICENSE`.
