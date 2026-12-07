import { test, expect } from "@playwright/test";
import { gotoApp, waitForStorage } from "./_support";

// Issue #69: the header Fix button and the Report a problem text box use the design tokens.
test("report dialog text box and header Fix button are token-styled", async ({ page }) => {
  const clean = await gotoApp(page, "/", { signin: "success", autoSignedIn: true, name: "Lane Founder" });
  await waitForStorage(page);
  const fix = page.locator("[data-contract=\x27CHIP.fix\x27]");
  if ((await fix.count()) > 0) {
    const f = await fix.first().evaluate((el) => {
      const s = getComputedStyle(el);
      return { t: s.textTransform, ff: s.fontFamily, r: s.borderTopLeftRadius };
    });
    expect(f.t).toBe("uppercase");
    expect(f.ff.toLowerCase()).toContain("mono");
    expect(f.r).toBe("0px");
  }
  await page.locator("[data-contract=\x27HELP.report\x27]").first().click();
  const dialog = page.getByRole("dialog", { name: /report a problem/i });
  const box = dialog.getByLabel(/what happened/i);
  const s = await box.evaluate((el) => {
    const c = getComputedStyle(el);
    return { border: c.borderTopColor, radius: c.borderTopLeftRadius, resize: c.resize };
  });
  expect(s.border).toBe("rgb(217, 217, 217)");
  expect(s.radius).toBe("4px");
  expect(s.resize).toBe("vertical");
  const lb = await dialog.getByText("What happened?", { exact: true }).boundingBox();
  const bb = await box.boundingBox();
  expect(bb!.y - (lb!.y + lb!.height)).toBeGreaterThanOrEqual(4);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
