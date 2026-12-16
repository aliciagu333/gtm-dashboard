import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp } from "./_support";

test.describe("BP-01b sign-in (F-S1-01)", () => {
  test("a visitor can continue with Google and sees their name (≤3 screens)", async ({ page }) => {
    const { errors } = await gotoApp(page, "/", { signin: "success", email: "founder@example.com", name: "Founder Example" });
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Try with sample data" })).toBeVisible();

    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect(page.getByText("Founder Example")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("a blocked popup shows how to allow it and the button stays usable (UI-96)", async ({ page }) => {
    await gotoApp(page, "/", { signin: "popup_blocked" });
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect(page.getByText(/pop-?up/i)).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  });

  test("a Workspace admin block shows the trust-this-app guide (SEC-53)", async ({ page }) => {
    await gotoApp(page, "/", { signin: "admin_block" });
    await page.getByRole("button", { name: "Continue with Google" }).click();
    await expect(page.getByText(/admin/i)).toBeVisible();
  });

  test("try with sample data enters a workspace marked Sample", async ({ page }) => {
    await gotoApp(page, "/", {});
    await page.getByRole("button", { name: "Try with sample data" }).click();
    await expect(page.getByText(/sample/i).first()).toBeVisible(); // D224: BP-24 adds a "Clear sample data" button to the banner
  });

  test("the sign-in screen has no accessibility violations", async ({ page }) => {
    await gotoApp(page, "/", {});
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
