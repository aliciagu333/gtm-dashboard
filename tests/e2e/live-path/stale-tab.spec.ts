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

/** From its next load, the page is busy for a while right after it reads who signed in, as on a slow computer. */
async function busyAtStart(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const real = Storage.prototype.getItem;
    let read = false;
    Storage.prototype.getItem = function (key: string) {
      const value = real.call(this, key);
      if (key === "gtm.signedIn" && !read) {
        read = true;
        console.log(value ? "read: signed in" : "read: signed out");
        const until = performance.now() + 6_000;
        while (performance.now() < until);
      }
      return value;
    };
  });
}

/** Deletes this device in `first`, but only after `second` has reloaded and read who signed in. */
async function deleteWhileOpening(first: Page, second: Page): Promise<void> {
  const read = second.waitForEvent("console", (m) => m.text().startsWith("read: "));
  await first.evaluate(
    () =>
      new Promise<void>((held) => {
        void navigator.locks.request("gtm-database", { mode: "shared" }, () => {
          held();
          return new Promise<void>((done) => ((window as unknown as { __go: () => void }).__go = done));
        });
      }),
  );
  await first.locator("[data-contract='DATA.delete_device']").click();
  await first.getByLabel("Type DELETE to confirm").fill("DELETE");
  await first.getByRole("button", { name: /confirm: remove it/i }).click();
  expect((await read).text()).toBe("read: signed in");
  await first.evaluate(() => (window as unknown as { __go: () => void }).__go());
  await expect(first.getByText(/Everything on this device was deleted/)).toBeVisible({ timeout: 45_000 });
}

async function expectForgotten(first: Page, second: Page): Promise<void> {
  await waitForStorage(second);
  await expect(signInButton(second)).toBeVisible();
  await waitForStorage(first);
  for (const page of [first, second]) {
    expect(await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }]))).not.toContain("founder@acme.example");
  }
}

test.describe("a second tab that is still opening while the first deletes this device", () => {
  test.describe.configure({ timeout: 150_000 });

  test("a slow second tab ends signed out and writes nothing back", async ({ context }) => {
    const { first, second } = await twoTabs(context);
    await busyAtStart(second);
    await deleteWhileOpening(first, second);
    await expectForgotten(first, second);
    await expect(second.getByRole("button", { name: "Sign out" })).toHaveCount(0);
  });

  test("a second tab whose company sign-in check loads last ends signed out", async ({ context, browserName }) => {
    const { first, second } = await twoTabs(context);
    await busyAtStart(second);
    // Only the small file with that check is slow; the rest still comes from the offline copy.
    let slowed = 0;
    await context.route(/\/_next\/static\/.*\.js/, async (r) => {
      const res = await r.fetch();
      const body = await res.text();
      if (body.includes('"completeSignIn"')) {
        slowed += 1;
        await new Promise((done) => setTimeout(done, 8_000));
      }
      await r.fulfill({ response: res, body });
    });
    await second.evaluate(async () => {
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) {
          if ((await (await cache.match(req))!.text()).includes('"completeSignIn"')) await cache.delete(req);
        }
      }
    });
    await deleteWhileOpening(first, second);
    await expectForgotten(first, second);
    await expect(second.getByRole("button", { name: "Sign out" })).toHaveCount(0);
    // Only Chromium lets a test slow down a file behind the service worker; the result is checked in all three.
    if (browserName === "chromium") expect(slowed).toBeGreaterThan(0);
  });
});
