import { test, expect } from "@playwright/test";
import { gotoApp, waitForStorage } from "./_support";

// Issue #59: chart bars must scale to each day's value (seedCost=runs: $0.25 and $0.40, rest $0).
test("chart bars are scaled to their values, tallest is full height, zero days are flat", async ({ page }) => {
  const clean = await gotoApp(page, "/settings", { autoSignedIn: true, seedCost: "runs" });
  await waitForStorage(page);
  const bars = page.locator(".bars .bar");
  await expect(bars).toHaveCount(7);
  const h = await bars.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
  const max = Math.max(...h);
  expect(max).toBeGreaterThan(20);
  expect(h.filter((x) => Math.abs(x - max) < 1)).toHaveLength(1); // only the $0.40 day is full height
  const mid = h.filter((x) => x > 1 && x < max - 1);
  expect(mid).toHaveLength(1); // the $0.25 day is ~62% of the tallest
  expect(mid[0] / max).toBeGreaterThan(0.55);
  expect(mid[0] / max).toBeLessThan(0.7);
  expect(h.filter((x) => x <= 1)).toHaveLength(5);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
