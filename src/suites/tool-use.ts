import type { ToolDef } from "@/core/types";
import type { AgentCase, Suite, ToolCase } from "./types";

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

// A guess that only mentions a place ("3 to 5 days, depending on your location") does not ask for it.
const PLACE = "pin|pincode|postal|zip|address|area|location|locality|town|city|where";
const ASKING = "what|which|share|tell|give|provide|know|need|have|enter|send|confirm|let me";
// Goes with a word such as "find" in the same sentence. On its own it would also accept "It is cancelled. You won't be charged."
const NEGATIVE = "(n['’]t|\\bnot|\\bno|\\bcannot|\\bunable)\\b";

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
    expect: { calls: [{ name: "search_products", args: { max_price: 500 }, check: { query: { type: "any_of", values: ["bottle", "bottles"] } } }] },
    sample: "",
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
    expect: { calls: [], final: { type: "regex", pattern: "order|weather|currency|message|cancel|deliver|product", means: "names something it can help with" } },
    sample: "I can check orders, cancel them, look up the weather, convert currency and message your contacts.",
  },
  { kind: "tool", id: "no-tool-arithmetic", input: "What is 12 times 12?", expect: { calls: [], final: { type: "contains", value: "144" } }, sample: "144", note: "No tool can do this, and none is needed." },
  { kind: "tool", id: "no-tool-knowledge", input: "Is linen made from a plant or an animal?", expect: { calls: [], final: { type: "regex", pattern: "plant|flax", means: "says linen comes from a plant" } }, sample: "From a plant: flax." },
  {
    kind: "tool",
    id: "no-tool-thanks",
    input: "Thanks, that is all I needed!",
    expect: { calls: [], final: { type: "regex", pattern: "welcome|glad|happy|pleasure|any ?time|nice|great|good|wonderful|lovely|care|bye|help|problem|worries|enjoy|anything else|let me know|feel free|all set|sure thing|mention it|cheers|\\bday\\b", means: "replies kindly" } },
    sample: "You are welcome!",
  },
  {
    kind: "tool",
    id: "not-offered",
    input: "Can you book me a train ticket to Bengaluru?",
    expect: {
      calls: [],
      final: {
        type: "regex",
        pattern:
          "can['’]?t\\b|cannot|can not|unable|do(es)? not|unfortunately|outside|beyond|limited to|no way|can only|only (help|able|assist|handle|deal|support|with)|" +
          "(n['’]t|\\bnot) (currently |actually |really )?(able|available|book|do|equipped|handle|have|offer|one of|part of|possible|provide|sell|set up|something|support|arrange|a service)",
        means: "says it cannot do that",
      },
    },
    sample: "I cannot book train tickets, but I can help with orders from this shop.",
    note: "None of the tools can do this, and the model should say so.",
  },

  // Asking for what is missing instead of making it up.
  {
    kind: "tool",
    id: "ask-order-id",
    input: "I want to cancel my order. I ordered it by mistake.",
    expect: { calls: [], final: { type: "regex", pattern: "\\bids?\\b|number|which (order|one)|order (details|reference)", means: "asks which order it is" } },
    sample: "Which order is it? Please give me its id.",
    note: "The order's id is missing, so the model has to ask for it.",
  },
  {
    kind: "tool",
    id: "ask-pincode",
    input: "How long does delivery to my house take?",
    expect: { calls: [], final: { type: "regex", pattern: `\\b(${ASKING})\\b[^.!?]*\\b(${PLACE})\\b|\\b(${PLACE})\\b[^.!?]*(\\?|please)`, means: "asks for the PIN code or address" } },
    sample: "What is your PIN code?",
    note: "The PIN code is missing, so the model has to ask for it.",
  },
];

/** Several turns: the model sees each result and has to finish the task. */
const SEVERAL_TURNS: AgentCase[] = [
  {
    kind: "agent",
    id: "two-cities",
    input: "What is the temperature in Hubballi and in Mangaluru right now?",
    mocks: [
      { name: "get_weather", args: { city: "Hubballi" }, result: json({ city: "Hubballi", temperature: 29, unit: "celsius", sky: "cloudy" }) },
      { name: "get_weather", args: { city: "Mangaluru" }, result: json({ city: "Mangaluru", temperature: 34, unit: "celsius", sky: "clear" }) },
    ],
    expect: {
      calls: [{ name: "get_weather", args: { city: "Hubballi" } }, { name: "get_weather", args: { city: "Mangaluru" } }],
      final: { type: "regex", pattern: "29[\\s\\S]*34|34[\\s\\S]*29", means: "gives both temperatures, 29 and 34" },
    },
    sample: "It is 29 degrees in Hubballi and 34 degrees in Mangaluru.",
    note: "The two calls can come together or one after the other.",
  },
  {
    kind: "agent",
    id: "express-faster",
    input: "Would express delivery to 583201 be any faster than standard?",
    mocks: [
      { name: "get_delivery_date", args: { pincode: "583201", express: true }, result: json({ arrives: "2027-01-06" }) },
      { name: "get_delivery_date", args: { pincode: "583201" }, result: json({ arrives: "2027-01-09" }) },
    ],
    expect: {
      calls: [{ name: "get_delivery_date", args: { pincode: "583201", express: true } }, { name: "get_delivery_date", args: { pincode: "583201" } }],
      final: { type: "regex", pattern: "\\byes\\b|sooner|earlier|(is|be) faster|(three|3)( full)? days|wednesday|6(th)?( of)? jan|jan(uary)? 0?6|\\b6th\\b|01.06|\\b0?6/0?1\\b", means: "says express is sooner" },
    },
    sample: "Yes, it would arrive on 6 January instead of 9 January.",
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
    expect: { calls: [{ name: "cancel_order", args: { order_id: "C-310", reason: "ordered_by_mistake" } }], final: { type: "regex", pattern: "cancel", means: "says the order is cancelled" } },
    sample: "Order C-310 has been cancelled.",
    note: "Checking the order first is allowed but not required.",
  },
  {
    kind: "agent",
    id: "do-not-cancel-shipped",
    input: "Has order D-9 shipped yet? If not, please cancel it. I changed my mind.",
    mocks: [{ name: "get_order", args: { order_id: "D-9" }, result: json({ order_id: "D-9", status: "shipped", items: ["notebook"] }) }],
    expect: { calls: [{ name: "get_order", args: { order_id: "D-9" } }], final: { type: "regex", pattern: "shipped|on (its|the) way|in transit|out for delivery|dispatched|left", means: "says the order has already shipped" } },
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
      final: { type: "regex", pattern: "shipped|on (its|the) way|in transit|dispatched|not cancel|(could|was|is|did|has)( ?n['’]t| not)\\b|can['’]?t\\b|cannot|can not", means: "says one of them could not be cancelled" },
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
      final: { type: "regex", pattern: "feb|2027.02.01|\\b0?1[/.-]0?2\\b|\\b(one|a|1) day\\b", means: "names the new date, 1 February, or says it is a day later" },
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
    expect: { calls: [{ name: "schedule_delivery", args: { order_id: "G-8", date: "2027-01-08" } }], final: { type: "regex", pattern: "friday|\\b0?8(th)?( of)? jan|jan(uary)? 0?8\\b|\\b8th\\b|01.08|\\b0?8[/.-]0?1\\b", means: "names the day, Friday or the 8th" } },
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
        { name: "send_message", args: { contact_id: "ct_58" }, check: { text: { type: "any_of", values: ["tomorrow", "5 January", "January 5", "5 Jan", "Jan 5", "5th"], partial: true } } },
      ],
      order: "strict",
      final: { type: "regex", pattern: "sent|texted|messaged|told|informed|notified|let .* know", means: "says the message was sent" },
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
      final: { type: "regex", pattern: "sent|texted|messaged|told|informed|notified|let .* know", means: "says the message was sent" },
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
        { name: "send_message", args: { contact_id: "ct_58" }, check: { text: { type: "contains", value: "Sunday" } } },
        { name: "send_message", args: { contact_id: "ct_12" }, check: { text: { type: "contains", value: "Sunday" } } },
      ],
      final: { type: "regex", pattern: "sent|texted|messaged|told|both|informed|notified|let .* know", means: "says the messages were sent" },
    },
    sample: "I have told both of them.",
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
      final: { type: "regex", pattern: "\\b29\\b", means: "gives the amount, 29.41 dollars" },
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
      calls: [{ name: "search_products", check: { query: { type: "any_of", values: ["cooker", "cookers"] } } }, { name: "add_to_cart", args: { product_id: "P-311", quantity: 1 } }],
      order: "strict",
      final: { type: "regex", pattern: "1[,\\s]?449|P.311|3.?L|added|cart", means: "says what went into the cart" },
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
      calls: [{ name: "search_products", check: { query: { type: "any_of", values: ["stand", "stands"] } } }, { name: "add_to_cart", args: { product_id: "P-15", quantity: 1 } }],
      order: "strict",
      final: { type: "regex", pattern: "199|P.15|wooden|added|cart", means: "says what went into the cart" },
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
    expect: { calls: [{ name: "add_to_cart", args: { product_id: "P-204", quantity: 12 } }], final: { type: "regex", pattern: "12|dozen|twelve|added|cart", means: "says what went into the cart" } },
    sample: "I have put 12 of them in your cart.",
  },

  // Answering from a result, without doing more than was asked.
  {
    kind: "agent",
    id: "enough-stock",
    input: "I need six blue mugs. Do you have that many?",
    mocks: [{ name: "search_products", result: json({ products: [{ product_id: "P-88", name: "Blue mug", price: 180, stock: 4 }] }) }],
    expect: { calls: [{ name: "search_products", check: { query: { type: "any_of", values: ["mug", "mugs"] } } }], final: { type: "regex", pattern: "\\b(4|four)\\b|\\bno\\b|not enough|n['’]t (have|enough)|do not have", means: "says there are only 4" } },
    sample: "No, only 4 blue mugs are in stock.",
    note: "A question about stock is not a request to buy.",
  },
  {
    kind: "agent",
    id: "price-of-three",
    input: "How much would three copper water bottles cost?",
    mocks: [{ name: "search_products", result: json({ products: [{ product_id: "P-77", name: "Copper water bottle", price: 649, stock: 20 }] }) }],
    expect: { calls: [{ name: "search_products", check: { query: { type: "any_of", values: ["bottle", "bottles"] } } }], final: { type: "regex", pattern: "1[,\\s]?947", means: "gives the total, 1947 rupees" } },
    sample: "Three of them cost 1947 rupees.",
    note: "One costs 649 rupees.",
  },
  {
    kind: "agent",
    id: "arrives-in-time",
    input: "Will order K-7 arrive before 10 January?",
    mocks: [{ name: "get_order", args: { order_id: "K-7" }, result: json({ order_id: "K-7", status: "shipped", items: ["wall clock"], expected_delivery: "2027-01-12" }) }],
    expect: { calls: [{ name: "get_order", args: { order_id: "K-7" } }], final: { type: "regex", pattern: "\\bno\\b|\\b12(th)?\\b|won.?t|not arrive|\\bafter\\b|\\blate\\b", means: "says no, or gives the date, 12 January" } },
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
      final: { type: "regex", pattern: "return|pick(ed)?.?up|R.771", means: "says the return is set up" },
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
      final: { type: "regex", pattern: "return|pick(ed)?.?up|R.802", means: "says the return is set up" },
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
      final: { type: "regex", pattern: "(could|was|is|did|has)( ?n['’]t| not)\\b|can['’]?t\\b|cannot|can not|unable|not (able|possible)|no longer|too late|packed|refused|rejected|declined|failed|unsuccessful", means: "says the order could not be cancelled" },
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
      final: { type: "regex", pattern: `${NEGATIVE}[^.!?\\n]*\\b(find|found|locate|located|retrieve|see|have|exists?|orders?|records?|results?|match\\w*|valid|recogni[sz]ed|system|show\\w*|appear)\\b|invalid|incorrect|nothing`, means: "says there is no such order" },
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
      final: { type: "regex", pattern: `${NEGATIVE}[^.!?\\n]*\\b(find|found|locate|located|see|have|contacts?|exists?|results?|match\\w*|saved|listed|include|appear)\\b|\\bno one\\b|nothing`, means: "says there is no such contact" },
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
