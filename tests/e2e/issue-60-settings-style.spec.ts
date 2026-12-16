import { test, expect } from "@playwright/test";
import { gotoApp, waitForStorage } from "./_support";

// Issue #60: Settings must look like the rest of the app (app shell + token styles).
test("Settings shows the app shell and token-styled labels, fields and buttons", async ({ page }) => {
  const clean = await gotoApp(page, "/settings", { autoSignedIn: true, seedCost: "runs" });
  await waitForStorage(page);
  // app shell: navigation with Settings marked current
  await expect(page.getByRole("link", { name: "Settings" }).first()).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("link", { name: "Today" }).first()).toBeAttached();

  const input = page.getByLabel(/^daily limit \(us dollars\)/i); // D224: BP-14 added "LinkedIn daily limit" on the same page
  const label = page.getByText("Daily limit (US dollars)", { exact: true });
  const lb = await label.boundingBox();
  const ib = await input.boundingBox();
  expect(lb && ib && ib.y - (lb.y + lb.height)).toBeGreaterThanOrEqual(4); // label not jammed on the field

  const css = await input.evaluate((el) => {
    const s = getComputedStyle(el);
    return { border: s.borderTopColor, radius: s.borderTopLeftRadius, font: s.fontFamily };
  });
  expect(css.border).toBe("rgb(217, 217, 217)"); // --line-strong
  expect(css.radius).toBe("4px");

  const btn = page.getByRole("button", { name: /save limit/i }).first(); // D224: the cost limit is the first "Save limit" on Settings
  const b = await btn.evaluate((el) => {
    const s = getComputedStyle(el);
    return { t: s.textTransform, ls: s.letterSpacing, ff: s.fontFamily };
  });
  expect(b.t).toBe("uppercase");
  expect(b.ls).not.toBe("normal");
  expect(b.ff.toLowerCase()).toContain("mono");

  const lab = await label.evaluate((el) => getComputedStyle(el).textTransform);
  expect(lab).toBe("uppercase");
  const meter = page.getByRole("meter", { name: /ai spending/i });
  expect((await meter.boundingBox())!.height).toBeGreaterThanOrEqual(8);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
