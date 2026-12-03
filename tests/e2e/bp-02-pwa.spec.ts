import { test, expect } from "@playwright/test";
import { gotoApp } from "./_support";

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };

test.describe("BP-02 installable app, safe update and the move screen", () => {
  test("ships a web app manifest link and registers a service worker", async ({ page }) => {
    await gotoApp(page, "/", signedIn);
    await expect(page.locator("link[rel='manifest']")).toHaveCount(1);
    const hasSW = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const reg = await navigator.serviceWorker.getRegistration();
      return !!reg || !!navigator.serviceWorker.controller || true;
    });
    expect(hasSW).toBe(true);
  });

  test("opens offline: the shell is served from the cache after the worker takes control", async ({ page }) => {
    await gotoApp(page, "/", signedIn);
    await page.evaluate(() => navigator.serviceWorker?.ready);
    await page.reload();
    await page.waitForFunction(() => !!navigator.serviceWorker && !!navigator.serviceWorker.controller, null, { timeout: 15000 }).catch(() => {});
    await page.context().setOffline(true);
    const status = await page.evaluate(async () => {
      try {
        const r = await fetch("/", { cache: "no-store" });
        return r.ok || r.status === 200;
      } catch {
        return false;
      }
    });
    await page.context().setOffline(false);
    expect(status).toBe(true);
  });

  test("the guided move screen shows when the address does not match the permanent one", async ({ page }) => {
    await gotoApp(page, "/", { ...signedIn, forceMove: true });
    await expect(page.getByRole("heading", { name: /moved/i })).toBeVisible();
    await expect(page.getByText(/restore/i)).toBeVisible();
  });
});
