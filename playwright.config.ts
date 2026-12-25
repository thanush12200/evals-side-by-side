import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:4173", trace: "retain-on-failure" },
  webServer: [
    // The built site, the same files that are deployed.
    { command: "npx serve -l 4173 out", url: "http://localhost:4173", reuseExistingServer: !process.env.CI },
    // The same site built with made-up recordings, so the tests do not depend on what real models answered.
    { command: "npx serve -l 4174 .record/site", url: "http://localhost:4174", reuseExistingServer: !process.env.CI },
  ],
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
});
