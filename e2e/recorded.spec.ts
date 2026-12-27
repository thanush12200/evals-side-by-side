import { expect, test, type Page } from "@playwright/test";
import { sideways } from "./sideways";

// The site built with the made-up recordings from make-runs.ts.
test.use({ baseURL: "http://localhost:4174" });

const recorded = (page: Page) => page.getByRole("region", { name: "How real models did" });

test("results are there at once, with no key, no click and no call to a provider", async ({ page }) => {
  const elsewhere: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).host !== "localhost:4174") elsewhere.push(r.url());
  });
  await page.goto("/");
  const section = recorded(page);
  await expect(section).toContainText("1 open model on GitHub's free machine and 2 models on free plans, 40 questions, each asked 3 times. Recorded 26 to 29 December 2026.");
  await expect(section.locator('[data-testid^="row-"]')).toHaveCount(3);
  await expect(section).toContainText("Not finished yet: Unfinished (20 of 120 answers).");
  await expect(section.getByRole("link", { name: "run 1" })).toHaveAttribute("href", "https://example.test/runs/1");
  expect(elsewhere).toEqual([]);
});

test("a model that is right only sometimes scores below its average", async ({ page }) => {
  await page.goto("/");
  const cells = recorded(page).getByTestId("row-local/shaky").getByRole("cell");
  const percent = async (n: number) => Number((await cells.nth(n).innerText()).match(/\d+/)![0]);
  expect(await percent(0)).toBeLessThan(await percent(2));
});

test("a verdict stays on one line, so that it does not make every row of a phone twice as high", async ({ page }) => {
  await page.goto("/");
  const verdict = recorded(page).getByTestId("row-test/guesser").getByText(/^(Behind the top|No clear difference)/);
  expect((await verdict.boundingBox())!.height).toBeLessThan(30);
});

test("when another model answered than the one asked for, its name is shown", async ({ page }) => {
  await page.goto("/");
  await expect(recorded(page).getByTestId("row-test/guesser")).toContainText("answered by other-lab/guesser-2");
  await expect(recorded(page).getByTestId("row-local/shaky")).toContainText("3 of 120 answers by other-lab/spare");
  await expect(recorded(page).getByTestId("row-test/steady")).not.toContainText("answered by");
});

test("an open model says whose it is, how large it is, and which file was used", async ({ page }) => {
  await page.goto("/");
  const section = recorded(page);
  await section.getByRole("button", { name: "Basics" }).click();
  await expect(section.getByTestId("row-local/shaky")).toContainText("Acme, 4.1 GB");
  await expect(section.getByTestId("row-local/unfinished")).toContainText("Acme, 12.1 GB");
  await expect(section.getByTestId("row-test/steady")).toContainText("on Test service");

  // Not all of them: gpt-oss-20b was made in 4 bits by its maker.
  await expect(section).toContainText("The open models are 4-bit files of 4.1 to 12.1 GB. Most of them were shortened to fit");

  await section.getByText("Which files, and how to run them yourself").click();
  const file = section.getByRole("listitem").filter({ hasText: "Unfinished" });
  await expect(file).toContainText("Apache-2.0");
  await expect(file).toContainText("It may think before it answers.");
  await expect(file).toContainText("Ran on Made-up Processor 2");
  await expect(file).toContainText("5e".repeat(32));
  await expect(file.getByRole("link", { name: "unfinished-with-a-long-name-Q4_K_M.gguf" })).toHaveAttribute("href", /resolve\/(0f){20}\/unfinished/);
  expect(await sideways(page)).toBeLessThanOrEqual(1);
});

test("the keyboard keeps its place while the answers load", async ({ page }) => {
  await page.goto("/");
  await recorded(page).getByRole("button", { name: "See every answer" }).focus();
  await page.keyboard.press("Enter");
  await expect(recorded(page).locator('[data-testid^="case-"]')).toHaveCount(40);
  await expect(recorded(page).getByRole("button", { name: "Hide the answers" })).toBeFocused();
});

test("every answer can be opened, round by round", async ({ page }) => {
  await page.goto("/");
  const section = recorded(page);
  await expect(section.locator('[data-testid^="case-"]')).toHaveCount(0);
  await section.getByRole("button", { name: "See every answer" }).click();
  await expect(section.locator('[data-testid^="case-"]')).toHaveCount(40);

  // "Shaky" is right in the first two rounds and wrong in the third on at least one case.
  const unsteady = section.locator("td", { hasText: "right 2 of 3 times" });
  const changed = await unsteady.count();
  expect(changed).toBeGreaterThan(0);
  await expect(section.locator('td[data-status="Pass"]', { hasText: "right 2 of 3 times" })).toHaveCount(changed);
  await section.getByRole("button", { name: "Round 3" }).click();
  await expect(section.getByRole("button", { name: "Round 3" })).toHaveAttribute("aria-pressed", "true");
  await expect(section.locator('td[data-status="Fail"]', { hasText: "right 2 of 3 times" })).toHaveCount(changed);

  await section.getByRole("button", { name: "Hide the answers" }).click();
  await expect(section.locator('[data-testid^="case-"]')).toHaveCount(0);
});

test("beside the answers stands what every model was told first", async ({ page }) => {
  await page.goto("/");
  const section = recorded(page);
  await section.getByRole("button", { name: "Basics" }).click();
  await section.getByRole("button", { name: "See every answer" }).click();
  // Without it nobody can see why "February 2028 has 29 days." does not pass.
  await expect(section.getByText("Answer with the answer only, on one line, with no explanation.")).toBeVisible();
});

test("the other test set can be chosen, and its data downloaded", async ({ page }) => {
  await page.goto("/");
  const section = recorded(page);
  await section.getByRole("button", { name: "Basics" }).click();
  await expect(section).toContainText("2 open models on GitHub's free machine and 2 models on free plans, 15 questions");
  const download = page.waitForEvent("download");
  await section.getByRole("link", { name: "Download the data" }).click();
  expect((await download).suggestedFilename()).toBe("basics.json");
});

test("a failed download of the answers says so and can be tried again", async ({ page }) => {
  await page.route("**/runs/tool-use.json", (route) => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto("/");
  const section = recorded(page);
  await section.getByRole("button", { name: "See every answer" }).click();
  await expect(section.getByRole("alert")).toContainText("could not be loaded");
  await section.getByRole("button", { name: "See every answer" }).click();
  await expect(section.locator('[data-testid^="case-"]')).toHaveCount(40);
});

test("visitors can still compare models themselves", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Compare models yourself" })).toBeVisible();
  await page.getByRole("button", { name: /^Run 15 cases on 3 models$/ }).click();
  await expect(page.getByRole("button", { name: "Download JSON" })).toBeVisible({ timeout: 40_000 });
});

test("the page fits a phone screen with the answers open", async ({ page }) => {
  await page.goto("/");
  await recorded(page).getByRole("button", { name: "See every answer" }).click();
  await expect(recorded(page).locator('[data-testid^="case-"]')).toHaveCount(40);
  expect(await sideways(page)).toBeLessThanOrEqual(1);

  // Long tool names break inside their own column instead of running into the next one.
  const row = recorded(page).getByTestId("case-cancel-one-of-two");
  await row.getByRole("button").click();
  await expect(row).toContainText("Expected:");
  const tooWide = await row.evaluate((tr) => [...tr.children].filter((cell) => cell.scrollWidth > cell.clientWidth).length);
  expect(tooWide).toBe(0);
});
