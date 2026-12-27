// Takes pictures of the page at phone and desktop size. Only for the time of working on it.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const out = ".record/pictures";
mkdirSync(out, { recursive: true });
const sites = { real: [4183, "out"], missing: [4184, ".record/site-missing"], madeup: [4185, ".record/site"] };
const browser = await chromium.launch();
for (const [site, [port, folder]] of Object.entries(sites)) {
  if (!existsSync(folder)) continue;
  const server = spawn("npx", ["serve", "-l", String(port), folder], { stdio: "ignore", detached: true });
  await new Promise((done) => setTimeout(done, 4000));
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    for (const colorScheme of ["light", "dark"]) {
      const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: width === 390 ? 2 : 1, hasTouch: width === 390, isMobile: width === 390 });
      await context.addInitScript((theme) => localStorage.setItem("theme", theme), colorScheme);
      const page = await context.newPage();
      page.on("console", (m) => m.type() === "error" && console.log(site, width, "console:", m.text().slice(0, 300)));
      page.on("pageerror", (e) => console.log(site, width, "error:", String(e).slice(0, 300)));
      await page.goto(`http://localhost:${port}/`);
      const name = (what) => `${out}/${site}-${width}-${colorScheme}-${what}.png`;
      const wide = async (what) => {
        const n = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        if (n > 1) console.log(`${name(what)}: the page is ${n} pixels wider than the screen`);
      };
      await page.screenshot({ path: name("top") });
      const section = page.getByRole("region", { name: "How real models did" });
      if (colorScheme === "light" && (await section.count()) > 0) {
        const sets = section.getByRole("group", { name: "Recorded sets" }).getByRole("button");
        for (let i = 0; i < Math.max(1, await sets.count()); i++) {
          const set = (await sets.count()) > 0 ? (await sets.nth(i).innerText()).toLowerCase().replace(/\W+/g, "-") : "only";
          if ((await sets.count()) > 0) await sets.nth(i).click();
          await section.screenshot({ path: name(`${set}-closed`) });
          await wide(set);
          for (const summary of await section.locator("summary").all()) await summary.click();
          await section.screenshot({ path: name(`${set}-details`) });
          await wide(`${set}-details`);
          for (const summary of await section.locator("summary").all()) await summary.click();
          await section.getByRole("button", { name: "See every answer" }).click();
          await section.locator('[data-testid^="case-"]').first().waitFor();
          const row = section.locator('[data-testid^="case-"]').filter({ has: page.locator('[data-status="Fail"]') }).first();
          if ((await row.count()) > 0) await row.getByRole("button").click();
          await section.getByRole("button", { name: "Hide the answers" }).scrollIntoViewIfNeeded();
          await page.screenshot({ path: name(`${set}-answers`) });
          if ((await row.count()) > 0) await row.screenshot({ path: name(`${set}-one-case`) });
          await wide(`${set}-answers`);
          // The answers whose verdict changed when the checks were repaired.
          for (const [round, id] of site === "real" && set === "tool-use" ? [[1, "a-day-later"], [2, "cancel-one-of-two"], [2, "price-of-three"]] : []) {
            await section.getByRole("button", { name: `Round ${round}` }).click();
            const one = section.getByTestId(`case-${id}`);
            await one.getByRole("button").click();
            await one.locator('td[data-status="Fail"]').first().screenshot({ path: name(`changed-${id}`) });
          }
          await section.getByRole("button", { name: "Hide the answers" }).click();
        }
      }
      await context.close();
    }
  }
  process.kill(-server.pid);
}
await browser.close();
