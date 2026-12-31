import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { waitForStorage } from "../_support";
import { GoogleCloud } from "./_google";

// Issue 225: a second open tab reloads while the first one deletes this device. If it was still
// starting when the first tab forgot the sign-in, it stayed signed in and wrote the founder's name
// and address back into the browser.
const signInButton = (p: Page) => p.getByRole("button", { name: /continue with google/i });

async function twoTabs(context: BrowserContext): Promise<{ first: Page; second: Page }> {
  await new GoogleCloud().install(context);
  const first = await context.newPage();
  await first.goto("/");
  await waitForStorage(first);
  await signInButton(first).click();
  await first.waitForURL(/\/setup/);
  await waitForStorage(first);
  await first.goto("/data");
  await waitForStorage(first);
  const second = await context.newPage();
  await second.goto("/");
  await waitForStorage(second);
  await expect(signInButton(second)).toHaveCount(0);
  return { first, second };
}

/** The page is busy right after it reads who signed in, as on a slow computer. */
async function busyAtStart(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const real = Storage.prototype.getItem;
    let read = false;
    Storage.prototype.getItem = function (key: string) {
      const value = real.call(this, key);
      if (key === "gtm.signedIn" && !read) {
        read = true;
        (window as unknown as { __read: string | null }).__read = value;
        const until = Date.now() + 6_000;
        while (Date.now() < until);
      }
      return value;
    };
  });
}

async function deleteDevice(page: Page): Promise<void> {
  await page.locator("[data-contract='DATA.delete_device']").click();
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await page.getByRole("button", { name: /confirm: remove it/i }).click();
  await expect(page.getByText(/Everything on this device was deleted/)).toBeVisible({ timeout: 45_000 });
}

async function expectForgotten(page: Page): Promise<void> {
  await waitForStorage(page);
  await expect(signInButton(page)).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain("founder@acme.example");
}

test.describe("a second tab that is still opening while the first deletes this device", () => {
  test.describe.configure({ timeout: 150_000 });

  test("a slow second tab ends signed out and writes nothing back", async ({ context }) => {
    const { first, second } = await twoTabs(context);
    await busyAtStart(second);
    await deleteDevice(first);
    await second.waitForFunction(() => "__read" in window);
    await expectForgotten(second);
    await expectForgotten(first);
  });

  test("a second tab whose company sign-in check loads last ends signed out", async ({ context, browserName }) => {
    const { first, second } = await twoTabs(context);
    await busyAtStart(second);
    let slowed = 0;
    await context.route(/\/_next\/static\/.*\.js/, async (r) => {
      const res = await r.fetch();
      const body = await res.text();
      if (body.includes("checkSignInDomain")) {
        slowed += 1;
        await new Promise((done) => setTimeout(done, 8_000));
      }
      await r.fulfill({ response: res, body });
    });
    await second.evaluate(async () => {
      for (const name of await caches.keys()) await caches.delete(name);
    });
    await deleteDevice(first);
    await second.waitForFunction(() => "__read" in window);
    await expectForgotten(second);
    // Only Chromium lets a test slow down a file behind the service worker; the result is checked in all three.
    if (browserName === "chromium") expect(slowed).toBeGreaterThan(0);
  });
});
