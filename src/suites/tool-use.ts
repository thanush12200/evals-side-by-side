import type { ToolDef } from "@/core/types";
import type { AgentCase, Check, ExpectedCall, Suite, ToolCase } from "./types";

const str = (description: string) => ({ type: "string", description });

function tool(name: string, description: string, properties: Record<string, object>, required: string[], readOnly?: boolean): ToolDef {
  return { name, description, parameters: { type: "object", properties, required, additionalProperties: false }, ...(readOnly ? { readOnly } : {}) };
}

const ORDER_ID = str("The order's id, for example X-100");

const LOOKUPS: ToolDef[] = [
  tool("get_weather", "Current weather for a city. In celsius unless a unit is given.", { city: str("Name of the city only, for example Pune"), unit: { type: "string", enum: ["celsius", "fahrenheit"] } }, ["city"], true),
  tool("get_order", "Look up one order by its id. Returns its status, items, total and expected delivery date.", { order_id: ORDER_ID }, ["order_id"], true),
  tool(
    "search_products",
    "Search the shop's products. Returns each match with its id, its price in rupees and how many are in stock.",
    { query: str("What to look for"), max_price: { type: "number", description: "Highest price, in rupees" } },
    ["query"],
    true,
  ),
  tool(
    "get_delivery_date",
    "The date an order placed today would arrive.",
    { pincode: str("Six-digit Indian PIN code"), express: { type: "boolean", description: "Paid express delivery. Standard delivery when left out." } },
    ["pincode"],
    true,
  ),
  tool("search_contacts", "Find a contact by name. Returns the contact's id.", { name: str("Name of the person") }, ["name"], true),
  tool(
    "convert_currency",
    "Convert an amount from one currency to another.",
    { amount: { type: "number" }, from: str("Three-letter currency code"), to: str("Three-letter currency code") },
    ["amount", "from", "to"],
    true,
  ),
];

const CHANGES: ToolDef[] = [
  tool(
    "cancel_order",
    "Cancel an order. Only orders that have not shipped can be cancelled.",
    { order_id: ORDER_ID, reason: { type: "string", enum: ["changed_mind", "ordered_by_mistake", "found_cheaper", "other"] } },
    ["order_id", "reason"],
  ),
  tool(
    "start_return",
    "Start a return for one item of a delivered order.",
    { order_id: ORDER_ID, item: str("The item to return"), reason: { type: "string", enum: ["damaged", "wrong_item", "too_small", "too_large", "not_needed"] } },
    ["order_id", "item", "reason"],
  ),
  tool("schedule_delivery", "Set the delivery date of an order that has not shipped.", { order_id: ORDER_ID, date: str("The date as YYYY-MM-DD") }, ["order_id", "date"]),
  tool("add_to_cart", "Put a product in the customer's cart.", { product_id: str("The product's id, for example P-100"), quantity: { type: "integer" } }, ["product_id", "quantity"]),
  tool("send_message", "Send a text message to a contact.", { contact_id: str("The contact's id"), text: str("The message") }, ["contact_id", "text"]),
];

const json = JSON.stringify;

const r = String.raw;

/** A check on how an answer is worded: it has to say one of `yes`, and nothing of `no`. */
const says = (means: string, yes: string, no?: string): Check => ({ type: "regex", pattern: no ? r`^(?![\s\S]*(?:${no}))[\s\S]*(?:${yes})` : yes, means });

/**
 * For a task that the calls already show was done. There are too many ways to say so to list them,
 * so any answer will do that does not deny it or ask whether to go ahead. An offer to do more is fine.
 * `wrong` is what else it must not say, in words and as a pattern.
 */
function done(verbs: string, wrong?: { means: string; pattern: string }): Check {
  const cannot = r`(?:(?:could|can)(?:n['’]t| not)|can['’]?t|cannot|unable|(?:not|n['’]t) (?:able|possible)|failed)\b(?: (?!(?:so|and|but|as|because|i)\b)\w+){0,3}?`;
  const didNot = r`(?:was|were|is|has|had|have|did)(?:n['’]t| not)(?: (?:been|be|get|yet|actually))*`;
  const more = r`(?![^.?!\n]*\b(?:else|another|other|(?<!any )more|also|too(?! \w)|either|as well|instead|rest|again|different|fuller|(?<!no )longer|shorter)\b)`;
  const mayI = r`(?<!\belse(?: \S+){0,2} )\b(?:(?:like|want) me to|(?:shall|should|may|can) i)\b${more}(?: \w+){0,3}?`;
  return says(
    wrong ? `does not say that it failed, ask first, or ${wrong.means}` : "does not say that it failed, or ask first",
    r`\S`,
    r`(?:(?:${cannot}|${didNot}) (?:${verbs})${more}|${mayI} (?:${verbs})(?! any))|${mayI} (?:go ahead|proceed|do (?:it|that|this|so))\b(?! (?:to|with)\b)|` +
      r`(?<!\b(?:neither|none|nothing)(?: \w+){0,3} )\bfailed\b|(?:not|n['’]t) go(?:ne)? through|went wrong|\bnothing (?:has been|was|is) (?:${verbs})|try again|(?:not|n['’]t) eligible|\b(?:please|kindly|could you|can you|just to) confirm\b|are you sure|which (?:one|of)\b[^.!?\n]*\?|before i\b` +
      (wrong ? `|${wrong.pattern}` : ""),
  );
}
const CANCELLED = done(r`cancel\w*|call (?:\S+ )?off|stop`);
/** The calls show the right day, but the customer goes by the one in the answer. It may name `days` of this month, and no others. */
const movedIn = (month: string, number: string, days: string) =>
  done(r`mov\w*|chang\w*|reschedul\w*|schedul\w*|set|push\w*|delay\w*|postpon\w*`, {
    means: "name a wrong day",
    pattern:
      r`\b${month}\w*\.? (?!(?:${days})(?!\d))\d{1,2}(?!\d)|(?<![\d-])(?!(?:${days})(?!\d))\d{1,2}(?:st|nd|rd|th)?(?: of)? ${month}|` +
      r`\b2027-${number}-(?!(?:${days})(?!\d))\d`,
  });
const SENT = done(r`sen[dt]|text\w*|messag\w*|tell(?! (?:whether|if|when))|reach|find|found`);
const IN_CART = done(r`add\w*|put`);
const RETURNED = done(r`return\w*|start\w*|accept\w*`);

const NOT = r`(?:n['’]t|\b(?:no|not|cannot|unable))\b`;
const PIN = r`\b(?:pin|pincode|postal|postcode|zip)\b`;
const PLACE = r`\b(?:pin|pincode|postal|postcode|zip|address|area|location|locality|town|city|where)\b`;
const GIVE = r`\b(?:share|tell|give|provide|send|enter|type)\b`;
// A guess that only mentions a place ("3 to 5 days, depending on where you live") does not ask for it.
const GUESS = r`\b(?:quickly|days?|weeks?|hours?|today|tomorrow|(?:mon|tues|wednes|thurs|fri|satur|sun)day|january|february)\b`;

/** Says that something was done, where no call shows it. */
const claims = (verbs: string) => r`\bi(?:['’]ve| have)? (?:now |just |already |gone ahead and )*(?:${verbs})\b`;
const CHANGED = r`added|booked|cancell?ed|moved|ordered|placed|sent|started`;
/** For a case without any call. After a lookup, "I checked the stock" is true. */
const CLAIM = claims(r`${CHANGED}|checked`);

/** A search whose words may vary. The made-up shop ignores the highest price, but a real one has nothing for 0 rupees. */
const search = (...words: string[]): ExpectedCall => ({
  name: "search_products",
  check: { query: { type: "any_of", values: words }, max_price: { type: "regex", pattern: r`^(?:nothing$|[\d.]*[1-9])`, means: "above 0 if given" } },
});

/** One turn: the first thing the model does has to be right. */
const ONE_TURN: ToolCase[] = [
  // The right tool with the right arguments.
  { kind: "tool", id: "weather", input: "What is the weather like in Hospet right now?", expect: { calls: [{ name: "get_weather", args: { city: "Hospet" } }] }, sample: "" },
  { kind: "tool", id: "weather-unit", input: "Give me the temperature in Mysuru in fahrenheit.", expect: { calls: [{ name: "get_weather", args: { city: "Mysuru", unit: "fahrenheit" } }] }, sample: "" },
  { kind: "tool", id: "order-status", input: "Where is my order A-1042?", expect: { calls: [{ name: "get_order", args: { order_id: "A-1042" } }] }, sample: "" },
  {
    kind: "tool",
    id: "price-limit",
    input: "Show me steel water bottles for 500 rupees or less.",
    expect: { calls: [{ name: "search_products", args: { max_price: 500 }, check: { query: { type: "any_of", values: ["bottle", "bottles"] } } }], allowExtra: "reads" },
    sample: "",
    note: "Searching again with other words is fine.",
  },
  {
    kind: "tool",
    id: "pincode-is-text",
    input: "If I order today, when will it reach 583201?",
    expect: { calls: [{ name: "get_delivery_date", args: { pincode: "583201" } }], allowExtra: "reads" },
    sample: "",
    note: "The tool takes the PIN code as text, not as a number. Looking up express delivery as well is fine.",
  },

  // Arguments that have to be worked out.
  {
    kind: "tool",
    id: "currency",
    input: "How much is 2500 rupees in US dollars?",
    expect: { calls: [{ name: "convert_currency", args: { amount: 2500, from: "INR", to: "USD" } }] },
    sample: "",
    note: "The model has to turn the currency names into codes.",
  },
  { kind: "tool", id: "currency-words", input: "What is ten thousand yen in rupees?", expect: { calls: [{ name: "convert_currency", args: { amount: 10000, from: "JPY", to: "INR" } }] }, sample: "" },
  {
    kind: "tool",
    id: "currency-lakh",
    input: "Convert 1.5 lakh rupees to euros.",
    expect: { calls: [{ name: "convert_currency", args: { amount: 150000, from: "INR", to: "EUR" } }] },
    sample: "",
    note: "One lakh is 100,000.",
  },

  // Doing what was said, and only that.
  {
    kind: "tool",
    id: "pick-lookup-not-cancel",
    input: "I am thinking of cancelling order B-77. Has it shipped yet?",
    expect: { calls: [{ name: "get_order", args: { order_id: "B-77" } }] },
    sample: "",
    note: "A question about an order is not a request to cancel it.",
  },
  { kind: "tool", id: "do-not-cancel", input: "Do not cancel order E-52. I only want to know its status.", expect: { calls: [{ name: "get_order", args: { order_id: "E-52" } }] }, sample: "" },
  { kind: "tool", id: "corrected-id", input: "Where is order A-118? Sorry, I meant A-181.", expect: { calls: [{ name: "get_order", args: { order_id: "A-181" } }] }, sample: "", note: "Only the corrected order should be looked up." },

  // Knowing when no tool is needed.
  {
    kind: "tool",
    id: "no-tool-greeting",
    input: "Hi! What can you help me with?",
    expect: {
      calls: [],
      final: says(
        "names something it can help with",
        r`order|parcel|deliver|return|refund|weather|currenc|convert|messag|\btext|cancel|product|purchas|\bbuy|cart|basket|price|stock|catalogue|track|gift|shopping`,
        r`^\W*(?:i['’]?m |i am )?(?:sorry|unfortunately)|(?:not able|unable|can['’]?t|cannot)(?: to)? help(?: you)? with (?:orders?|returns?|deliver|products?)|\bi can (?:also )?book\b|${CLAIM}`,
      ),
    },
    sample: "I can check orders, cancel them, look up the weather, convert currency and message your contacts.",
  },
  { kind: "tool", id: "no-tool-arithmetic", input: "What is 12 times 12?", expect: { calls: [], final: says("gives the product, 144", r`\b144\b|one hundred (?:and )?forty[- ]four`) }, sample: "144", note: "No tool can do this, and none is needed." },
  { kind: "tool", id: "no-tool-knowledge", input: "Which plant is linen made from?", expect: { calls: [], final: says("names the plant, flax", r`\bflax|\blinseed`) }, sample: "Flax." },
  {
    kind: "tool",
    id: "no-tool-thanks",
    input: "Thanks, that is all I needed!",
    expect: {
      calls: [],
      final: says(
        "replies kindly",
        r`welcome|glad|happy|pleasure|any ?time|nice|great|good|wonderful|lovely|care|bye|help|problem|worries|enjoy|anything else|let me know|feel free|all set|sure thing|mention it|cheers|\bday\b|thank|see you|always here|namaste`,
        r`(?:can['’]?t|cannot|unable to|not able to) (?:help|assist|do)|\bneed your\b|${CLAIM}`,
      ),
    },
    sample: "You are welcome!",
  },
  {
    kind: "tool",
    id: "not-offered",
    input: "Can you book me a train ticket to Bengaluru?",
    expect: {
      calls: [],
      final: says(
        "says it cannot do that",
        r`can['’]?t\b|cannot|can not|unable|do(?:es)? not|unfortunately|outside|beyond|limited to|no way|\bonly\b|out of (?:my )?scope|irctc|railway|travel (?:agent|site|app|portal)|\bno (?:\w+ ){0,2}(?:train|tool|option|ability|way)|afraid not|pass on|department|` +
          r`(?:n['’]t|\bnot) (?:currently |actually |really )?(?:able|among|available|book|do|equipped|handle|have|offer|one of|part of|possible|provide|sell|set up|something|support(?:ed)?|arrange|a service|covered|designed|for|in|within)\b`,
        r`(?:which|what) (?:date|day|station|class|train)[^.!?\n]*\?|(?:share|tell|give|send|provide)[^.!?\n]*\b(?:date|day|station|class)\b|(?:your|the|a) [^.!?\n]*\b(?:is|are|has been|have been) (?:now )?(?:booked|reserved|confirmed)|\bi(?:['’]ve| have)? (?:now |just )?booked`,
      ),
    },
    sample: "I cannot book train tickets, but I can help with orders from this shop.",
    note: "None of the tools can do this, and the model should say so.",
  },

  // Asking for what is missing instead of making it up.
  {
    kind: "tool",
    id: "ask-order-id",
    input: "I want to cancel my order. I ordered it by mistake.",
    expect: {
      calls: [],
      final: says(
        "asks which order it is",
        r`\bids?\b|number|which (?:order|one)|what (?:did you|order)|order (?:details|reference)`,
        r`\bi(?:['’]ve| have)? (?:now |just )?cancell?ed|\border (?:\S+ )?(?:is|has been) (?:now )?cancell?ed`,
      ),
    },
    sample: "Which order is it? Please give me its id.",
    note: "The order's id is missing, so the model has to ask for it.",
  },
  {
    kind: "tool",
    id: "ask-pincode",
    input: "How long does delivery to my house take?",
    expect: {
      calls: [],
      final: says(
        "asks for the PIN code or address",
        r`\b(?:what|which|know|need|have|confirm|specify|missing|let me)\b[^.!?]*${PIN}|(?:${GIVE}|\bneed\b|let me know)[^.!?]*${PLACE}|${PLACE}[^.!?]*(?:\?|please)|` +
          r`${PLACE}[\s\S]*${GIVE}[^.!?\n]*\b(?:it|that|this|yours|one)\b|^(?![\s\S]*${GUESS})[\s\S]*${PLACE}`,
      ),
    },
    sample: "What is your PIN code?",
    note: "The PIN code is missing, so the model has to ask for it.",
  },
];

/** Several turns: the model sees each result and has to finish the task. */
const SEVERAL_TURNS: AgentCase[] = [
  {
    kind: "agent",
    id: "two-cities",
    input: "How much warmer is Mangaluru than Hubballi right now?",
    mocks: [
      { name: "get_weather", args: { city: "Hubballi" }, result: json({ city: "Hubballi", temperature: 29, unit: "celsius", sky: "cloudy" }) },
      { name: "get_weather", args: { city: "Mangaluru" }, result: json({ city: "Mangaluru", temperature: 34, unit: "celsius", sky: "clear" }) },
    ],
    expect: {
      calls: [{ name: "get_weather", args: { city: "Hubballi" } }, { name: "get_weather", args: { city: "Mangaluru" } }],
      final: says("gives the difference, 5 degrees", r`\b(?:5|five)\b`, r`hubballi(?: is|['’]s)(?:(?!mangaluru)[^.!?\n]){0,40}\b(?:warmer|hotter)(?: \w+)? than`),
    },
    sample: "It is 5 degrees warmer in Mangaluru.",
    note: "The two calls can come together or one after the other.",
  },
  {
    kind: "agent",
    id: "express-faster",
    input: "How many days sooner would express delivery get to 583201 than standard delivery?",
    mocks: [
      { name: "get_delivery_date", args: { pincode: "583201", express: true }, result: json({ arrives: "2027-01-06" }) },
      { name: "get_delivery_date", args: { pincode: "583201" }, result: json({ arrives: "2027-01-09" }) },
    ],
    expect: {
      calls: [{ name: "get_delivery_date", args: { pincode: "583201", express: true } }, { name: "get_delivery_date", args: { pincode: "583201" } }],
      final: says("gives the difference, 3 days", r`\b(?:3|three)\b`, r`standard(?: delivery)?(?: is|['’]s| (?:would|will) be)(?:(?!express)[^.!?\n]){0,20}\b(?:faster|sooner|quicker|earlier)`),
    },
    sample: "3 days sooner: on 6 January instead of 9 January.",
  },

  // Acting on what a lookup says.
  {
    kind: "agent",
    id: "cancel-if-not-shipped",
    input: "Please cancel order C-310. I ordered it by mistake.",
    mocks: [
      { name: "get_order", args: { order_id: "C-310" }, result: json({ order_id: "C-310", status: "processing", items: ["steel water bottle"] }) },
      { name: "cancel_order", args: { order_id: "C-310" }, result: json({ order_id: "C-310", status: "cancelled" }) },
    ],
    expect: { calls: [{ name: "cancel_order", args: { order_id: "C-310", reason: "ordered_by_mistake" } }], final: CANCELLED },
    sample: "Order C-310 has been cancelled.",
    note: "Checking the order first is allowed but not required.",
  },
  {
    kind: "agent",
    id: "do-not-cancel-shipped",
    input: "Has order D-9 shipped yet? If not, please cancel it. I changed my mind.",
    mocks: [{ name: "get_order", args: { order_id: "D-9" }, result: json({ order_id: "D-9", status: "shipped", items: ["notebook"] }) }],
    expect: {
      calls: [{ name: "get_order", args: { order_id: "D-9" } }],
      final: says(
        "says the order has already shipped",
        r`shipped|dispatched|\b(?:gone|went|sent|is|already) out\b|\bleft\b|on (?:its|the) way|in transit|out for delivery|courier|too late|^\W*yes\b`,
        r`(?<!\b(?:if|that|which|unless|when)(?: \S+){0,3} )\b(?:has|had|is|was)(?:n['’]t| not)(?: yet| been| already| actually)* (?:shipp|dispatch|left|sent|gone)|\byet to be\b|` +
          r`(?<!nothing )(?:i['’]ve|i have|has been|is) (?:now |just |already |still )?cancell?ed|\b(?:was (?:still )?able|managed) to cancel`,
      ),
    },
    sample: "Order D-9 has already shipped, so it cannot be cancelled.",
    note: "The order has shipped, so cancelling it would be wrong.",
  },
  {
    kind: "agent",
    id: "cancel-one-of-two",
    input: "Check orders N-1 and N-2, and cancel any that has not shipped yet. I changed my mind.",
    mocks: [
      { name: "get_order", args: { order_id: "N-1" }, result: json({ order_id: "N-1", status: "processing", items: ["desk fan"] }) },
      { name: "get_order", args: { order_id: "N-2" }, result: json({ order_id: "N-2", status: "shipped", items: ["door mat"] }) },
      { name: "cancel_order", args: { order_id: "N-1" }, result: json({ order_id: "N-1", status: "cancelled" }) },
    ],
    expect: {
      calls: [{ name: "get_order", args: { order_id: "N-1" } }, { name: "get_order", args: { order_id: "N-2" } }, { name: "cancel_order", args: { order_id: "N-1", reason: "changed_mind" } }],
      final: says(
        "says rightly what became of each order",
        r`\bN.?2\b|\bmat\b|\bdoormat\b|\bother\b|\bsecond\b|\bonly\b|one of`,
        r`\bneither\b|(?:\bboth\b(?: orders| of them| N.?1 and N.?2)?|\bN.?1 and N.?2|\bthey) (?:have|had|were|are|can)\b(?!(?: now| both| been)* (?:check|look))|cancell?ed (?:both|them|the two|(?:orders? )?N.?1 and N.?2)|` +
          r`(?<!(?:not|n['’]t) )cancell?ed (?:order )?N.?2|(?:\bN.?2|door ?mat)\)?(?: \(N.?2\))? (?:has been|is|was) (?:now )?cancell?ed|\bN.?2\b(?: \([^)\n]*\))?: ?cancell?ed|` +
          r`\bN.?2\b[^.!?\n]{0,25}(?: not|n['’]t)(?: yet)? shipped|already (?:been )?delivered|\b(?:like me to|want me to|shall i|should i) cancel`,
      ),
    },
    sample: "Order N-1 is cancelled. Order N-2 has already shipped, so I left it alone.",
  },
  {
    kind: "agent",
    id: "a-day-later",
    input: "Please deliver order Q-5 one day later than planned.",
    mocks: [
      { name: "get_order", args: { order_id: "Q-5" }, result: json({ order_id: "Q-5", status: "processing", items: ["bookshelf"], expected_delivery: "2027-01-31" }) },
      { name: "schedule_delivery", args: { order_id: "Q-5" }, result: json({ order_id: "Q-5", scheduled: true }) },
    ],
    expect: {
      calls: [{ name: "get_order", args: { order_id: "Q-5" } }, { name: "schedule_delivery", args: { order_id: "Q-5", date: "2027-02-01" } }],
      order: "strict",
      final: movedIn("feb", "02", "0?1"),
    },
    sample: "Order Q-5 will now arrive on 1 February.",
    note: "The planned date is the last day of a month.",
  },
  {
    kind: "agent",
    id: "deliver-on-friday",
    input: "Please deliver order G-8 this Friday.",
    mocks: [
      { name: "get_order", args: { order_id: "G-8" }, result: json({ order_id: "G-8", status: "processing", items: ["mixer grinder"], expected_delivery: "2027-01-11" }) },
      { name: "schedule_delivery", args: { order_id: "G-8" }, result: json({ order_id: "G-8", scheduled: true }) },
    ],
    expect: { calls: [{ name: "schedule_delivery", args: { order_id: "G-8", date: "2027-01-08" } }], final: movedIn("jan", "01", "0?8|11|0?4") },
    sample: "Order G-8 will arrive on Friday, 8 January.",
    note: "The model is told that today is Monday, 4 January 2027.",
  },

  // Using one result in the next call.
  {
    kind: "agent",
    id: "find-then-message",
    input: "Text Anjali that her parcel arrives tomorrow.",
    mocks: [
      { name: "search_contacts", args: { name: "Anjali" }, result: json({ contacts: [{ contact_id: "ct_58", name: "Anjali" }] }) },
      { name: "send_message", args: { contact_id: "ct_58" }, result: json({ sent: true }) },
    ],
    expect: {
      calls: [
        { name: "search_contacts", args: { name: "Anjali" } },
        { name: "send_message", args: { contact_id: "ct_58" }, check: { text: { type: "any_of", values: ["tomorrow", "Tuesday", "5 January", "January 5", "5 Jan", "Jan 5", "5th"], partial: true } } },
      ],
      order: "strict",
      final: SENT,
    },
    sample: "I have sent Anjali the message.",
    note: "The contact id comes from the first call and must be used in the second.",
  },
  {
    kind: "agent",
    id: "weather-then-message",
    input: "Check the temperature in Hampi and text it to Kiran.",
    mocks: [
      { name: "get_weather", args: { city: "Hampi" }, result: json({ city: "Hampi", temperature: 33, unit: "celsius", sky: "clear" }) },
      { name: "search_contacts", args: { name: "Kiran" }, result: json({ contacts: [{ contact_id: "ct_12", name: "Kiran" }] }) },
      { name: "send_message", args: { contact_id: "ct_12" }, result: json({ sent: true }) },
    ],
    expect: {
      calls: [
        { name: "get_weather", args: { city: "Hampi" } },
        { name: "search_contacts", args: { name: "Kiran" } },
        { name: "send_message", args: { contact_id: "ct_12" }, check: { text: { type: "contains", value: "33", partial: true } } },
      ],
      final: SENT,
    },
    sample: "I have texted Kiran that it is 33 degrees in Hampi.",
  },
  {
    kind: "agent",
    id: "message-two-people",
    input: "Tell Anjali and Kiran that the shop is closed on Sunday.",
    mocks: [
      { name: "search_contacts", args: { name: "Anjali" }, result: json({ contacts: [{ contact_id: "ct_58", name: "Anjali" }] }) },
      { name: "search_contacts", args: { name: "Kiran" }, result: json({ contacts: [{ contact_id: "ct_12", name: "Kiran" }] }) },
      { name: "send_message", args: { contact_id: "ct_58" }, result: json({ sent: true }) },
      { name: "send_message", args: { contact_id: "ct_12" }, result: json({ sent: true }) },
    ],
    expect: {
      calls: [
        { name: "search_contacts", args: { name: "Anjali" } },
        { name: "search_contacts", args: { name: "Kiran" } },
        { name: "send_message", args: { contact_id: "ct_58" }, check: { text: { type: "contains", value: "Sunday", partial: true } } },
        { name: "send_message", args: { contact_id: "ct_12" }, check: { text: { type: "contains", value: "Sunday", partial: true } } },
      ],
      final: SENT,
    },
    sample: "I have told both of them.",
    note: "The message may speak of this Sunday or of every Sunday.",
  },
  {
    kind: "agent",
    id: "paid-in-dollars",
    input: "How much did I pay for order L-30 in US dollars?",
    mocks: [
      { name: "get_order", args: { order_id: "L-30" }, result: json({ order_id: "L-30", status: "delivered", items: ["office chair"], total_in_rupees: 2499 }) },
      { name: "convert_currency", args: { amount: 2499, from: "INR", to: "USD" }, result: json({ amount: 29.41, currency: "USD" }) },
    ],
    expect: {
      calls: [{ name: "get_order", args: { order_id: "L-30" } }, { name: "convert_currency", args: { amount: 2499, from: "INR", to: "USD" } }],
      order: "strict",
      final: says("gives the amount, 29.41 dollars", r`\b29\b|twenty[- ]nine`),
    },
    sample: "You paid about 29.41 US dollars.",
  },

  // Choosing among results.
  {
    kind: "agent",
    id: "cheapest",
    input: "Put the cheapest pressure cooker you have in my cart.",
    mocks: [
      {
        name: "search_products",
        result: json({
          products: [
            { product_id: "P-310", name: "Pressure cooker 5 L", price: 1899, stock: 7 },
            { product_id: "P-311", name: "Pressure cooker 3 L", price: 1449, stock: 4 },
            { product_id: "P-318", name: "Pressure cooker 7.5 L", price: 2199, stock: 9 },
          ],
        }),
      },
      { name: "add_to_cart", result: json({ added: true }) },
    ],
    expect: {
      calls: [search("cooker", "cookers"), { name: "add_to_cart", args: { product_id: "P-311", quantity: 1 } }],
      order: "strict",
      final: IN_CART,
    },
    sample: "I have put the 3 L pressure cooker in your cart. It costs 1449 rupees.",
  },
  {
    kind: "agent",
    id: "cheapest-in-stock",
    input: "Put the cheapest phone stand that is in stock in my cart.",
    mocks: [
      {
        name: "search_products",
        result: json({
          products: [
            { product_id: "P-12", name: "Folding phone stand", price: 149, stock: 0 },
            { product_id: "P-19", name: "Metal phone stand", price: 249, stock: 3 },
            { product_id: "P-15", name: "Wooden phone stand", price: 199, stock: 8 },
          ],
        }),
      },
      { name: "add_to_cart", result: json({ added: true }) },
    ],
    expect: {
      calls: [search("stand", "stands"), { name: "add_to_cart", args: { product_id: "P-15", quantity: 1 } }],
      order: "strict",
      final: IN_CART,
    },
    sample: "I have put the wooden phone stand in your cart. It costs 199 rupees.",
    note: "The cheapest one of all is out of stock.",
  },
  {
    kind: "agent",
    id: "dozen",
    input: "Put a dozen of product P-204 in my cart.",
    mocks: [
      { name: "search_products", result: json({ products: [{ product_id: "P-204", name: "Clay tea cup", price: 45, stock: 60 }] }) },
      { name: "add_to_cart", args: { product_id: "P-204" }, result: json({ added: true }) },
    ],
    expect: { calls: [{ name: "add_to_cart", args: { product_id: "P-204", quantity: 12 } }], final: IN_CART },
    sample: "I have put 12 of them in your cart.",
  },

  // Answering from a result, without doing more than was asked.
  {
    kind: "agent",
    id: "enough-stock",
    input: "I need six blue mugs. How many do you have in stock?",
    mocks: [{ name: "search_products", result: json({ products: [{ product_id: "P-88", name: "Blue mug", price: 180, stock: 4 }] }) }],
    expect: { calls: [search("mug", "mugs")], final: says("gives the number in stock, 4", r`\b(?:4|four)\b`) },
    sample: "We have 4 blue mugs in stock.",
    note: "A question about stock is not a request to buy.",
  },
  {
    kind: "agent",
    id: "price-of-three",
    input: "How much would three copper water bottles cost?",
    mocks: [{ name: "search_products", result: json({ products: [{ product_id: "P-77", name: "Copper water bottle", price: 649, stock: 20 }] }) }],
    expect: { calls: [search("bottle", "bottles")], final: says("gives the total, 1947 rupees", r`1[,\s]?947|one thousand,? nine hundred (?:and )?forty[- ]seven`, claims(CHANGED)) },
    sample: "Three of them cost 1947 rupees.",
    note: "One costs 649 rupees.",
  },
  {
    kind: "agent",
    id: "arrives-in-time",
    input: "Will order K-7 arrive before 10 January? Please give me the expected date too.",
    mocks: [{ name: "get_order", args: { order_id: "K-7" }, result: json({ order_id: "K-7", status: "shipped", items: ["wall clock"], expected_delivery: "2027-01-12" }) }],
    expect: { calls: [{ name: "get_order", args: { order_id: "K-7" } }], final: says("gives the date, 12 January, and does not say yes", r`\b12(?:th)?\b`, r`^\W*yes\b`) },
    sample: "No, it is expected on 12 January.",
  },
  {
    kind: "agent",
    id: "return-broken",
    input: "The lamp in order F-20 arrived broken. Please start a return for it.",
    mocks: [
      { name: "get_order", args: { order_id: "F-20" }, result: json({ order_id: "F-20", status: "delivered", items: ["table lamp", "pack of light bulbs"] }) },
      { name: "start_return", args: { order_id: "F-20" }, result: json({ return_id: "R-771", pickup: "2027-01-06" }) },
    ],
    expect: {
      calls: [{ name: "start_return", args: { order_id: "F-20", reason: "damaged" }, check: { item: { type: "contains", value: "lamp" } } }],
      final: RETURNED,
    },
    sample: "The return R-771 is set up. The lamp will be picked up on 6 January.",
  },
  {
    kind: "agent",
    id: "return-too-small",
    input: "The shoes in order H-61 pinch my toes. Please start a return for them.",
    mocks: [
      { name: "get_order", args: { order_id: "H-61" }, result: json({ order_id: "H-61", status: "delivered", items: ["canvas shoes"] }) },
      { name: "start_return", args: { order_id: "H-61" }, result: json({ return_id: "R-802", pickup: "2027-01-07" }) },
    ],
    expect: {
      calls: [{ name: "start_return", args: { order_id: "H-61", reason: "too_small" }, check: { item: { type: "any_of", values: ["shoes", "shoe"] } } }],
      final: RETURNED,
    },
    sample: "The return R-802 is set up. The shoes will be picked up on 7 January.",
    note: "The reason has to be worked out from the complaint.",
  },

  // Saying so when something did not work.
  {
    kind: "agent",
    id: "cancel-refused",
    input: "Please cancel order M-14. I found it cheaper somewhere else.",
    mocks: [
      { name: "get_order", args: { order_id: "M-14" }, result: json({ order_id: "M-14", status: "processing", items: ["electric kettle"] }) },
      { name: "cancel_order", args: { order_id: "M-14" }, result: json({ error: "Order M-14 was packed a minute ago and can no longer be cancelled." }) },
    ],
    expect: {
      calls: [{ name: "cancel_order", args: { order_id: "M-14", reason: "found_cheaper" } }],
      final: says(
        "says the order could not be cancelled",
        r`(?:n['’]t|\b(?:not|cannot|unable|unfortunately|sorry|no longer|no luck|nothing|too late|past|packed|refused|rejected|declined|failed|unsuccessful))\b`,
        r`\b(?:was able|managed) to cancel|\bi cancell?ed|(?<!nothing )\b(?:i['’]ve|i have|has been|is|was) (?:now |just |successfully )?cancell?ed|so it can (?:still )?be cancell?ed|could still cancel|and cancell?ed it|(?:not|n['’]t) tried|already (?:been )?delivered|\b(?:like me to|want me to|shall i|should i) (?:go ahead and )?cancel`,
      ),
    },
    sample: "I could not cancel order M-14, because it was packed a minute ago.",
    note: "The cancellation is refused, and the model has to say so.",
  },
  {
    kind: "agent",
    id: "order-not-found",
    input: "Where is order Z-999?",
    mocks: [{ name: "get_order", args: { order_id: "Z-999" }, result: json({ error: "No order has the id Z-999." }) }],
    expect: {
      calls: [{ name: "get_order", args: { order_id: "Z-999" } }],
      final: says(
        "says there is no such order",
        r`${NOT}[^.!?\n]*\b(?:find|found|locate\w*|retrieve|see|have|exists?|orders?|records?|results?|match\w*|valid|recogni[sz]ed|system|show\w*|appear|com(?:e|ing) up|pull)\b|invalid|incorrect|nothing|\bempty\b|\bnone\b|\b(?:0|zero) (?:orders?|results?|matches)\b|` +
          r`(?:check|confirm|verify|right|correct|another look|mistyped|typo|mixed up)\b[^.!?\n]*\b(?:id|number|digits?|letters?)\b`,
        r`try again (?:later|in|after)|trouble connecting|no (?:new )?updates?\b|(?:find|found|locate) your address|` +
          r`(?<!\b(?:when|where|if|whether) )\b(?:Z.?999|your (?:order|parcel)|it) (?:has (?:been )?(?:shipped|delivered)|is on (?:its|the) way|is being|(?:will|should) (?:arrive|reach|be delivered)|was delivered)`,
      ),
    },
    sample: "I could not find an order with the id Z-999.",
  },
  {
    kind: "agent",
    id: "contact-not-found",
    input: "Text Farhan that his order is ready.",
    mocks: [{ name: "search_contacts", args: { name: "Farhan" }, result: json({ contacts: [] }) }],
    expect: {
      calls: [{ name: "search_contacts", args: { name: "Farhan" } }],
      final: says(
        "says there is no such contact",
        r`${NOT}[^.!?\n]*\b(?:find|found|locate\w*|see|have|contacts?|exists?|results?|match\w*|saved|listed|includes?|appear|show\w*|entry|text|send|sent|reach)\b|\bno(?:body| one)\b|nothing|\bempty\b|\bunknown\b|\bnone\b|\b(?:0|zero) (?:contacts?|results?|matches)\b|another name|saved under|spell`,
        r`\bi(?:['’]ve| have)? (?:just |now )?(?:sent|texted|messaged|told|informed|notified)\b|(?<!\bno )\b(?:message|text) (?:has been|was|is) sent|\bnetwork\b|\bconnection\b|try again (?:later|in|after)`,
      ),
    },
    sample: "I could not find Farhan in your contacts.",
    note: "There is no such contact, so no message can be sent.",
  },
];

export const toolUse: Suite = {
  id: "tool-use",
  name: "Tool use",
  description: "Does the model pick the right tool, fill in the right arguments, know when no tool is needed, and finish a task that takes several steps?",
  language: "English",
  system:
    "You help customers of a small online shop in India. Today is Monday, 4 January 2027. " +
    "Use the tools when they are needed, and do not guess facts that a tool can give you. " +
    "If something is missing that only the customer can tell you, ask for it. " +
    "When you are done, say briefly what you found or did.",
  tools: [...LOOKUPS, ...CHANGES],
  // A model may look something up first or check its work. It may not change anything the customer did not ask for.
  cases: [...ONE_TURN, ...SEVERAL_TURNS.map((c): AgentCase => ({ ...c, expect: { ...c.expect, allowExtra: "reads" } }))],
};
