import { expect, test, type Page, type Request } from "@playwright/test";
import { sideways } from "./sideways";

const ALLOWED_HOSTS = new Set(["localhost:4173", "openrouter.ai"]);
// A made-up value for this test. It is not a real key.
const TEST_KEY = "test-key-not-real";

/** Record every request the page makes, so the tests can check where data went. */
function watch(page: Page): Request[] {
  const seen: Request[] = [];
  page.on("request", (r) => seen.push(r));
  return seen;
}

/** The part of the page where visitors run models themselves. Recorded results, if there are any, sit above it. */
const own = (page: Page) => page.getByRole("region", { name: "Compare models yourself" });

async function runDemo(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: /^Run 15 cases on 3 models$/ }).click();
  await expect(own(page).getByRole("heading", { name: "Result" })).toBeVisible();
  // The run is over when the download buttons appear.
  await expect(page.getByRole("button", { name: "Download JSON" })).toBeVisible({ timeout: 40_000 });
}

test("a first-time visitor can run the demo and read the result", async ({ page }) => {
  await runDemo(page);
  const rows = page.locator('[data-testid^="row-demo/"]');
  await expect(rows).toHaveCount(3);
  await expect(rows.first()).toContainText("Highest score");
  await expect(rows.first()).toContainText("14/15");
  await expect(own(page).getByText(/too close to call on 15 cases/)).toBeVisible();
});

test("opening a case shows why each answer passed or failed", async ({ page }) => {
  await runDemo(page);
  const row = own(page).getByTestId("case-sum");
  await row.getByRole("button", { name: "What is 17 + 26?" }).click();
  await expect(row).toContainText("Matches the expected answer");
  await expect(row).toContainText('Expected "43"');
  await expect(row).toContainText("Expected: 43");
});

test("the disagreement filter hides cases the models agree on", async ({ page }) => {
  await runDemo(page);
  const all = await own(page).locator('[data-testid^="case-"]').count();
  await page.getByLabel("Only cases where models disagree").check();
  const some = await own(page).locator('[data-testid^="case-"]').count();
  expect(some).toBeGreaterThan(0);
  expect(some).toBeLessThan(all);
});

test("a pasted test set is used, and a broken one says what is wrong", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Use my own" }).click();
  await page.getByLabel("Paste your test set").fill('{"cases":[{"input":"x","check":{"type":"nope"}}]}');
  await page.getByRole("button", { name: "Use this test set" }).click();
  // Next.js adds its own hidden alert region, so the visible message is picked by its tag.
  await expect(page.locator('p[role="alert"]')).toContainText("Case 1: check type must be one of");

  await page.getByRole("button", { name: "Fill in the example" }).click();
  await page.getByRole("button", { name: "Use this test set" }).click();
  await expect(page.getByRole("button", { name: /^Run 2 cases on 3 models$/ })).toBeVisible();
  await page.getByRole("button", { name: "See the cases" }).click();
  await expect(page.getByText("Expected: Bengaluru or Bangalore")).toBeVisible();
});

test("a test set of orders shows the basket before the message, and the one that should come out", async ({ page }) => {
  const line = (item_id: string, quantity: number) => ({ item_id, quantity });
  const takeOut = { kind: "order", id: "take-out", input: "Take out the bread", basket: [line("milk", 2), line("bread", 1)], expect: { basket: [line("milk", 2)] } };
  await page.goto("/");
  await page.getByRole("button", { name: "Use my own" }).click();
  await page.getByLabel("Paste your test set").fill(JSON.stringify({ name: "Orders: Kannada in English letters, with a longer name", cases: [takeOut] }));
  await page.getByRole("button", { name: "Use this test set" }).click();
  await page.getByRole("button", { name: "See the cases" }).click();
  await expect(page.getByText("Basket now: 2 x milk, 1 x bread")).toBeVisible();
  await expect(page.getByText("Expected: a basket of 2 x milk")).toBeVisible();
  expect(await sideways(page), "a long name must not widen the page").toBeLessThanOrEqual(1);

  await page.getByRole("button", { name: /^Run 1 case on 3 models$/ }).click();
  await expect(page.getByRole("button", { name: "Download JSON" })).toBeVisible({ timeout: 40_000 });
  const row = own(page).getByTestId("case-take-out");
  await expect(row.getByRole("list", { name: "Tool calls" }).first()).toContainText("set_basket(2 x milk)");
  await expect(row).not.toContainText("Basket now");
  await row.getByRole("button", { name: "Take out the bread" }).click();
  await expect(row).toContainText("Basket now: 2 x milk, 1 x bread");
  await expect(row).toContainText("The basket is right");
});

test("a finished run is kept and can be opened again after a reload", async ({ page }) => {
  await runDemo(page);
  await page.reload();
  await expect(own(page).getByRole("heading", { name: "Result" })).toHaveCount(0);
  await page.getByRole("heading", { name: "Your earlier runs" }).scrollIntoViewIfNeeded();
  await page.getByRole("region", { name: "Your earlier runs" }).getByRole("button").first().click();
  await expect(page.locator('[data-testid^="row-demo/"]')).toHaveCount(3);
});

test("the page fits a phone screen without sideways scrolling", async ({ page }) => {
  await runDemo(page);
  expect(await sideways(page)).toBeLessThanOrEqual(1);
});

test("a run with a key asks before spending, and the key goes only to the provider", async ({ page }) => {
  const seen = watch(page);
  // Stand in for the provider, so no real service is called.
  await page.route("https://openrouter.ai/api/v1/models", (route) =>
    route.fulfill({ json: { data: [{ id: "acme/test-model", name: "Test Model", pricing: { prompt: "0.000001", completion: "0.000002" } }, { id: "acme/embedding-1" }] } }),
  );
  await page.route("https://openrouter.ai/api/v1/chat/completions", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/event-stream",
      body: [
        `data: ${JSON.stringify({ choices: [{ delta: { content: "43" } }] })}`,
        `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}`,
        `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 20, completion_tokens: 1 } })}`,
        "data: [DONE]",
        "",
      ].join("\n\n"),
    }),
  );

  await page.goto("/");
  for (const name of [/Remove Demo: careful/, /Remove Demo: hasty/, /Remove Demo: guesser/]) {
    await page.getByRole("button", { name }).click();
  }
  await page.getByLabel("Provider").selectOption("openrouter");
  await page.getByLabel("OpenRouter API key").fill(TEST_KEY);
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByLabel("Model", { exact: true }).fill("acme/test-model");
  await page.getByRole("button", { name: "Add model" }).click();

  await page.getByRole("button", { name: /^Run 15 cases on 1 model$/ }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("This will make 15 paid calls with your key");
  await expect(dialog).toContainText("Rough cost");
  // Nothing has been sent to the chat endpoint before the visitor agrees.
  expect(seen.filter((r) => r.url().includes("/chat/completions"))).toHaveLength(0);

  await dialog.getByRole("button", { name: "Run and spend" }).click();
  await expect(page.getByRole("button", { name: "Download JSON" })).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-testid^="row-openrouter/"]')).toContainText("1/15");

  expect(seen.filter((r) => r.url().includes("/chat/completions"))).toHaveLength(15);
  for (const r of seen) {
    const host = new URL(r.url()).host;
    expect(ALLOWED_HOSTS.has(host), `unexpected request to ${host}`).toBe(true);
    const carriesKey = JSON.stringify(r.headers()).includes(TEST_KEY) || (r.postData() ?? "").includes(TEST_KEY) || r.url().includes(TEST_KEY);
    if (carriesKey) expect(host, "the key left for a host that is not the provider").toBe("openrouter.ai");
  }
  // The saved run must not hold the key either.
  const stored = await page.evaluate(() => JSON.stringify(window.localStorage));
  expect(stored).not.toContain(TEST_KEY);
});

test("the tool-use set shows each model's calls and why a path passed or failed", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Test set").selectOption("tool-use");
  await page.getByRole("button", { name: "See the cases" }).click();
  await expect(page.getByText('Expected: get_weather(city: "Hospet")')).toBeVisible();
  await page.getByRole("button", { name: /^Run 40 cases on 3 models$/ }).click();
  await expect(page.getByRole("button", { name: "Download JSON" })).toBeVisible({ timeout: 40_000 });

  const careful = page.getByTestId("row-demo/demo-careful");
  await expect(careful).toContainText("/40");

  // A several-step case lists the calls in order and names the turns it took.
  const row = own(page).getByTestId("case-find-then-message");
  await row.getByRole("button", { name: /Text Anjali/ }).click();
  await expect(row).toContainText("then an answer that does not say that it failed, or ask first");
  await expect(row.getByRole("list", { name: "Tool calls" }).first()).toContainText("search_contacts");
  await expect(row).toContainText("turns");
});
