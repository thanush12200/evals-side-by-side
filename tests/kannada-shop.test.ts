import { describe, expect, it } from "vitest";
import { CATALOGUE, SYSTEM } from "@/suites/kannada/shop";

describe("the made-up shop", () => {
  it("gives every item its own id, name with size, and price", () => {
    expect(new Set(CATALOGUE.map((i) => i.id)).size).toBe(CATALOGUE.length);
    expect(new Set(CATALOGUE.map((i) => `${i.name} ${i.size}`)).size).toBe(CATALOGUE.length);
    for (const item of CATALOGUE) {
      expect(item.id).toMatch(/^[a-z]+(_[a-z0-9]+)+$/);
      expect(item.kn).toMatch(/[\u0c80-\u0cff]/);
      expect(item.size).toMatch(/^\d+ (g|kg|ml|L|pcs|bunch)$/);
      expect(item.price).toBeGreaterThan(0);
    }
  });

  it("shows the model every item", () => {
    for (const item of CATALOGUE) expect(SYSTEM).toContain(`${item.id}: ${item.name} (${item.kn}), ${item.size}, ₹${item.price}`);
  });

  it("asks for sugar at a price that is found nowhere else, so an answer that names it can be checked", () => {
    const sugar = CATALOGUE.find((i) => i.name === "Sugar")!;
    expect(SYSTEM.match(new RegExp(`(?<!\\d)${sugar.price}(?!\\d)`, "g"))).toHaveLength(1);
  });

  it("has more than one oil and more than one rice, so that asking for just that needs a question back", () => {
    expect(CATALOGUE.filter((i) => i.name.endsWith("Oil")).length).toBeGreaterThan(2);
    expect(CATALOGUE.filter((i) => i.name.endsWith("Rice")).length).toBeGreaterThan(2);
  });
});
