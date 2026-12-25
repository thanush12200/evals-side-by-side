import type { Page } from "@playwright/test";

/** How far the page is wider than the screen. A phone widens window.innerWidth to fit the page, so that cannot be used. */
export const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
