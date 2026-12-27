import { test, expect } from "@playwright/test";
import { gotoApp, scanAxe } from "./_support";

// App shell: rail, role badge, workspace name, page title, hidden h1, bottom tab bar,
// user menu (sign out + activity). Exercises:
// @ctl:SHELL.rail.today @ctl:SHELL.rail.accounts @ctl:SHELL.rail.meetings @ctl:SHELL.rail.settings
// @ctl:SHELL.tabbar.today @ctl:SHELL.tabbar.accounts @ctl:SHELL.tabbar.meetings @ctl:SHELL.tabbar.settings
// @ctl:SHELL.signout @ctl:CMP.activity.open

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };

test.describe("BP-02 app shell", () => {
  test("shows the rail with every Owner destination and marks the current one", async ({ page }) => {
    const { errors } = await gotoApp(page, "/", signedIn);
    const rail = page.getByRole("navigation", { name: /main/i });
    for (const name of ["Today", "Accounts", "Meetings", "Settings"]) {
      await expect(rail.getByRole("link", { name: new RegExp(name) })).toBeVisible();
    }
    await expect(page.getByRole("link", { name: /Today/ }).first()).toHaveAttribute("aria-current", "page");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("the page has one hidden h1 naming the page and the document title is '{Workspace} · Today'", async ({ page }) => {
    await gotoApp(page, "/", signedIn);
    await expect(page).toHaveTitle(/Lane · Today/);
    // The framework can write the static title back after the workspace opens; ours must return.
    await page.evaluate(() => {
      document.querySelector("title")!.textContent = "Outbound";
    });
    await expect(page).toHaveTitle("Lane · Today");
    const h1 = page.locator("h1");
    await expect(h1).toHaveCount(1);
    await expect(h1).toHaveText(/Today/);
  });

  test("the served page names the app, says what it does and links the privacy policy", async ({ request }) => {
    const html = await (await request.get("/")).text();
    expect(html).toContain("<title>Outbound</title>");
    expect(html).toContain("Outbound</");
    expect(html).toContain("get outreach drafts you approve before anything sends");
    expect(html).toContain('href="/privacy');
    expect(html).toContain('name="google-site-verification" content="QZXZi2hxNj8sY5sxhr7TWcqOMiUXSL4RdNGdtZs2IZM"');
  });

  test("shows the role badge in words next to the workspace name", async ({ page }) => {
    await gotoApp(page, "/", signedIn);
    await expect(page.getByText("Owner", { exact: false })).toBeVisible();
    await expect(page.getByText("Lane", { exact: false }).first()).toBeVisible();
  });

  test("the user menu opens Activity and signs out", async ({ page }) => {
    await gotoApp(page, "/", signedIn);
    await page.locator("[data-contract='CMP.activity.open']").first().click();
    await expect(page.getByRole("heading", { name: /Activity/i })).toBeVisible();
    await page.locator("[data-contract='SHELL.signout']").first().click();
    await expect(page.getByRole("button", { name: /Continue with Google/i })).toBeVisible();
  });

  test("under 860px a bottom tab bar is used and the home reflows at 320px with no horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    const { errors } = await gotoApp(page, "/", signedIn);
    await expect(page.locator("[data-contract='SHELL.tabbar.today']")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("the shell has no axe violations", async ({ page, browserName }) => {
    await gotoApp(page, "/", signedIn);
    const results = await scanAxe(page, browserName);
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
