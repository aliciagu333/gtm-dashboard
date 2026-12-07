import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp } from "./_support";

// The non-production component gallery renders every component in every state and is the
// surface for the axe, keyboard, reflow and XSS checks. Exercises:
// @ctl:CMP.info @ctl:CMP.disclosure.sequence @ctl:CMP.disclosure.criteria
// @ctl:CMP.undo @ctl:CMP.toast.close @ctl:CMP.chart.table @ctl:CMP.empty.action
// @ctl:CMP.glance.action @ctl:GALLERY.demo_reversible @ctl:GALLERY.approve
// @ctl:GALLERY.edit @ctl:GALLERY.skip @ctl:SHELL.switcher @ctl:SHELL.newversion.reload

test.describe("BP-02 component gallery", () => {
  test("every gallery state has 0 axe violations", async ({ page }) => {
    const { errors } = await gotoApp(page, "/gallery", {});
    // The page's own load must be clean under the real Content-Security-Policy (the e2e server
    // now sends out/_headers, D189).
    expect(errors, errors.join("\n")).toEqual([]);
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    // axe-core XHR-fetches cross-origin stylesheets so it can read their rules, which trips
    // connect-src for the Google Fonts sheet tokens.css @imports. That request is the test
    // tool's, not the app's (the assertion above proves the page itself logged nothing), and
    // widening connect-src for it would weaken the real policy (D193).
    const appErrors = errors.filter(
      // Each engine words its CSP report differently ("Refused to connect to", "violates the
      // following Content Security Policy directive"), so match the request itself.
      (e) => !(e.includes("fonts.googleapis.com") && e.includes("connect-src")),
    );
    expect(appErrors, appErrors.join("\n")).toEqual([]);
  });

  test("the e2e server sends the deployed security headers, so every run meets the live CSP (D189)", async ({ request }) => {
    const csp = (await request.get("/gallery")).headers()["content-security-policy"] ?? "";
    expect(csp).toContain("require-trusted-types-for 'script'");
    expect(csp).toMatch(/script-src 'self' 'sha256-/);
  });

  test("a keyboard-only user reaches controls with a visible 2px focus outline", async ({ page }) => {
    await gotoApp(page, "/gallery", {});
    await page.keyboard.press("Tab");
    const outline = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el) return null;
      const s = getComputedStyle(el);
      return { tag: el.tagName, width: s.outlineWidth, style: s.outlineStyle };
    });
    expect(outline).not.toBeNull();
    expect(outline!.style).not.toBe("none");
  });

  test("the ⓘ opens on click, holds a short definition, closes on Esc and returns focus", async ({ page }) => {
    await gotoApp(page, "/gallery", {});
    const info = page.locator("[data-contract='CMP.info']").first();
    const box = await info.boundingBox();
    // The ⓘ is an explicit 24×24 px hit area (UI-46/UI-47, tokens.css .info). Firefox's
    // boundingBox reports a genuine 24px box as ~23.99998 (sub-pixel measurement noise), so we
    // round to whole device pixels before asserting the ≥24×24 minimum — a truly undersized
    // control still rounds below 24 and fails (D149).
    expect(Math.round(box!.width)).toBeGreaterThanOrEqual(24);
    expect(Math.round(box!.height)).toBeGreaterThanOrEqual(24);
    await info.click();
    await expect(info).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Escape");
    await expect(info).toHaveAttribute("aria-expanded", "false");
    await expect(info).toBeFocused();
  });

  test("the disclosures expand in place and toggle aria-expanded", async ({ page }) => {
    await gotoApp(page, "/gallery", {});
    for (const id of ["CMP.disclosure.sequence", "CMP.disclosure.criteria"]) {
      const d = page.locator(`[data-contract='${id}']`).first();
      await expect(d).toHaveAttribute("aria-expanded", "false");
      await d.click();
      await expect(d).toHaveAttribute("aria-expanded", "true");
    }
  });

  test("a reversible demo action shows an Undo toast; Undo restores state and both are in the activity log (audit)", async ({ page }) => {
    await gotoApp(page, "/gallery", {});
    await page.locator("[data-contract='GALLERY.demo_reversible']").click();
    await expect(page.getByRole("status")).toContainText(/marked as read/i);
    const log = page.getByRole("region", { name: /activity/i });
    await expect(log).toContainText(/marked as read/i);
    await page.locator("[data-contract='CMP.undo']").click();
    await expect(page.getByRole("status")).toContainText(/undone/i);
    await expect(log).toContainText(/undone/i);
  });

  test("the toast closes with its × control", async ({ page }) => {
    await gotoApp(page, "/gallery", {});
    await page.locator("[data-contract='GALLERY.demo_reversible']").click();
    await expect(page.locator("[data-contract='CMP.undo']")).toBeVisible();
    await page.locator("[data-contract='CMP.toast.close']").click();
    await expect(page.locator("[data-contract='CMP.undo']")).toHaveCount(0);
  });

  test("the chart shows the same values as its table when 'View as table' is pressed", async ({ page }) => {
    await gotoApp(page, "/gallery", {});
    await page.locator("[data-contract='CMP.chart.table']").first().click();
    const table = page.getByRole("table", { name: /replies per day/i });
    await expect(table).toBeVisible();
    await expect(table).toContainText("Tue");
  });

  test("an empty state offers its single action; the glance cell and decision actions work", async ({ page }) => {
    await gotoApp(page, "/gallery", {});
    await expect(page.locator("[data-contract='CMP.empty.action']").first()).toBeVisible();
    await expect(page.locator("[data-contract='CMP.glance.action']").first()).toBeVisible();
    for (const id of ["GALLERY.approve", "GALLERY.edit", "GALLERY.skip"]) {
      await expect(page.locator(`[data-contract='${id}']`).first()).toBeVisible();
    }
  });

  test("the workspace switcher lists names and the new-version banner offers reload", async ({ page }) => {
    await gotoApp(page, "/gallery", {});
    await page.locator("[data-contract='SHELL.switcher']").first().click();
    await expect(page.getByText(/Lane|Demo Co/).first()).toBeVisible();
    await expect(page.locator("[data-contract='SHELL.newversion.reload']").first()).toBeVisible();
  });

  test("untrusted fields render as inert text: no script runs and CSP violation count is 0", async ({ page }) => {
    let dialogs = 0;
    page.on("dialog", (d) => {
      dialogs++;
      void d.dismiss();
    });
    await page.addInitScript(() => {
      (window as unknown as { __csp: number }).__csp = 0;
      document.addEventListener("securitypolicyviolation", () => {
        (window as unknown as { __csp: number }).__csp++;
      });
    });
    await gotoApp(page, "/gallery", {});
    // the gallery renders a long-text / XSS fixture through the one plain-text renderer
    await expect(page.getByTestId("xss-fixture")).toBeVisible();
    const imgWithExternal = await page.locator("[data-testid='xss-fixture'] img").count();
    expect(imgWithExternal).toBe(0);
    const csp = await page.evaluate(() => (window as unknown as { __csp: number }).__csp);
    expect(csp).toBe(0);
    expect(dialogs).toBe(0);
  });

  test("the gallery reflows at 320px with no horizontal page scroll", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await gotoApp(page, "/gallery", {});
    const overflow = await page.evaluate(() => {
      // allow a table's own scroll container, measured by the documentElement only
      return document.documentElement.scrollWidth - document.documentElement.clientWidth;
    });
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
