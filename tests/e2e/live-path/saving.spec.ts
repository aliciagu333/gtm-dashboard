import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { waitForStorage } from "../_support";
import { GoogleCloud, readDb } from "./_google";

// D272-D275 (Alicia, live: "it didn't save again"). These run the site as a founder gets it: signed
// out, no test switch, Google answered at the network. Each one saves something, leaves the page the
// way a founder does, and looks for it again on screen and in the database.
// @ctl:DATA.restore_version

const SELL = "We sell a docs tool for support teams.\nSupport leads at SaaS companies buy it.\nIt halves their reply time.";
const signInButton = (p: Page) => p.getByRole("button", { name: /continue with google/i });

async function open(context: BrowserContext, path = "/"): Promise<Page> {
  const page = await context.newPage();
  await page.goto(path);
  await waitForStorage(page);
  return page;
}

async function signIn(page: Page): Promise<void> {
  await signInButton(page).click();
  await expect(signInButton(page)).toHaveCount(0);
}

/** A new founder's first minutes: sign in, who approves, the data notice, what they sell. */
async function startSetup(context: BrowserContext): Promise<Page> {
  const page = await open(context);
  await signIn(page);
  await page.waitForURL(/\/setup/);
  await waitForStorage(page);
  await page.getByRole("radio", { name: "Me", exact: true }).check();
  await page.locator("[data-contract='CMP.approver.continue']").click();
  await page.getByRole("button", { name: "I understand" }).click();
  await page.locator("[data-contract='SETUP.claude.skip']").click();
  await page.getByRole("button", { name: "Write it instead" }).click();
  await page.getByLabel("What you sell, in about 3 sentences").fill(SELL);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Looks right" }).click();
  await expect.poll(async () => (await profile(page)).length).toBe(1);
  return page;
}

const profile = (page: Page) => readDb<{ p: unknown }>(page, "select product_profile as p from workspaces where product_profile is not null");
const popups = (page: Page) => page.evaluate(() => (window as unknown as { __fakeGis?: { requests: number } }).__fakeGis?.requests ?? 0);

async function go(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await waitForStorage(page);
}

const backedUp = (page: Page) => expect(page.getByTestId("backup-chip").first()).toContainText("Backed up", { timeout: 75_000 });

test.describe("everything saves, as on the live site", () => {
  test.describe.configure({ timeout: 240_000 });

  test("setup answers survive a reload, and backups run by themselves on every page without a new Google pop-up", async ({ context }) => {
    const google = new GoogleCloud();
    await google.install(context);
    const page = await startSetup(context);
    const before = await profile(page);
    await go(page, "/setup?step=company");
    await expect(page.getByLabel("Who buys it", { exact: true })).toHaveValue(/Support leads/);

    await go(page, "/data");
    await backedUp(page);
    expect(google.backups().length).toBeGreaterThan(0);
    expect(await popups(page)).toBe(0);
    expect(await profile(page)).toEqual(before);
    // The token is in the worker's memory only, never in anything stored (GC-G4).
    const stored = await page.evaluate(async () => {
      const cached = await Promise.all((await caches.keys()).map(async (k) => (await (await caches.open(k)).keys()).map((r) => r.url)));
      return JSON.stringify([{ ...localStorage }, { ...sessionStorage }, cached]);
    });
    expect(stored).not.toContain("ya29.");
    expect(JSON.stringify(await readDb(page, "select * from settings_local"))).not.toContain("ya29.");
  });

  test("leaving a page in the middle of a backup: the next page finishes it and says so", async ({ context }) => {
    const google = new GoogleCloud();
    await google.install(context);
    const page = await open(context);
    await signIn(page);
    await page.waitForURL(/\/setup/);
    await waitForStorage(page);
    await go(page, "/data"); // setup had just started a backup
    await backedUp(page);
    expect(google.backups().length).toBeGreaterThan(0);
  });

  test("a new browser gets everything back at sign-in, before setup can start over", async ({ context, browser }) => {
    const google = new GoogleCloud();
    await google.install(context);
    const first = await startSetup(context);
    const saved = await profile(first);
    await go(first, "/data");
    await backedUp(first);

    const other = await browser.newContext();
    await google.install(other);
    const page = await open(other);
    await signIn(page);
    await expect(page.getByText(/Your work is back on this device/)).toBeVisible({ timeout: 45_000 });
    await waitForStorage(page);
    expect(await profile(page)).toEqual(saved);
    expect(new URL(page.url()).pathname).toBe("/");
    await other.close();
  });

  test("signing out ends Google access everywhere, and signing in again finds the same work", async ({ context }) => {
    const google = new GoogleCloud();
    await google.install(context);
    const page = await startSetup(context);
    const saved = await profile(page);
    await go(page, "/");
    await page.locator("[data-contract='SHELL.signout']").first().click();
    await expect(signInButton(page)).toBeVisible();
    await page.reload();
    await waitForStorage(page);
    await expect(signInButton(page)).toBeVisible();
    await signIn(page);
    expect(await profile(page)).toEqual(saved);
    await go(page, "/data");
    await backedUp(page);
  });

  test("Restore a version brings an older version back, and what was here can be brought back too", async ({ context }) => {
    const google = new GoogleCloud();
    await google.install(context);
    const page = await startSetup(context);
    await go(page, "/data");
    await backedUp(page);
    const old = await profile(page);
    const first = google.backups().length;

    await go(page, "/setup?step=company");
    await page.getByLabel("Who buys it", { exact: true }).fill("Founders of clinics");
    await page.getByRole("button", { name: "Looks right" }).click();
    await expect.poll(async () => JSON.stringify(await profile(page))).toContain("Founders of clinics");
    await go(page, "/data");
    await expect.poll(() => google.backups().length, { timeout: 30_000 }).toBeGreaterThan(first);
    await backedUp(page);

    const pick = async (nth: (listed: number) => number, where: string) => {
      await page.locator("[data-contract='DATA.restore']").click();
      const rows = page.getByRole("region", { name: "Backup versions" }).getByRole("listitem").filter({ hasText: where });
      await expect(rows.first()).toBeVisible();
      // D284: the last restore's line is gone by now, or it would pass for this one's.
      await expect(page.getByText(/Your version from .* is back/)).toHaveCount(0);
      await rows.nth(nth(await rows.count())).getByRole("button", { name: /^restore the version/i }).click();
      await page.locator("[data-contract='DATA.restore_version']").click();
      await expect(page.getByText(/Your version from .* is back/)).toBeVisible({ timeout: 45_000 });
      await waitForStorage(page);
    };
    // A second tab is open, as it often is: it lets go and comes back on the restored version.
    const second = await open(context, "/");
    // The list is newest first; the version to go back to is the last one made before the change.
    await pick((listed) => listed - first, "Google Drive");
    expect(await profile(page)).toEqual(old);
    await waitForStorage(second);
    expect(await profile(second)).toEqual(old);
    await second.close();
    await pick(() => 0, "Copy on this device");
    expect(JSON.stringify(await profile(page))).toContain("Founders of clinics");
  });

  test("Delete everything on this device really removes it, with a second tab open, and Drive keeps the backup", async ({ context }) => {
    const google = new GoogleCloud();
    await google.install(context);
    const page = await startSetup(context);
    const saved = await profile(page);
    await go(page, "/data");
    await backedUp(page);
    const kept = google.backups().length;
    const second = await open(context, "/");

    await page.locator("[data-contract='DATA.delete_device']").click();
    await page.getByLabel("Type DELETE to confirm").fill("DELETE");
    await page.getByRole("button", { name: /confirm: remove it/i }).click();
    await expect(page.getByText(/Everything on this device was deleted/)).toBeVisible({ timeout: 45_000 });
    await waitForStorage(page);
    expect(await profile(page)).toHaveLength(0);
    expect(google.backups().length).toBeGreaterThanOrEqual(kept);
    await waitForStorage(second);
    await expect(signInButton(second)).toBeVisible();

    await signIn(second);
    await expect(second.getByText(/Your work is back on this device/)).toBeVisible({ timeout: 45_000 });
    await waitForStorage(second);
    expect(await profile(second)).toEqual(saved);
  });

  test("a restore cut off half way opens with the work that was here", async ({ context }) => {
    const google = new GoogleCloud();
    await google.install(context);
    const page = await startSetup(context);
    await go(page, "/data");
    await backedUp(page);
    const saved = await profile(page);
    // The browser removes the old database, then the tab dies before the new one is written.
    await page.evaluate(() => {
      const real = indexedDB.deleteDatabase.bind(indexedDB);
      indexedDB.deleteDatabase = (name: string) => {
        const req = real(name);
        return name.startsWith("/pglite/") ? (new EventTarget() as unknown as IDBOpenDBRequest) : req;
      };
    });
    await page.locator("[data-contract='DATA.restore']").click();
    await page.getByRole("region", { name: "Backup versions" }).getByRole("button", { name: /^restore the version/i }).first().click();
    await page.locator("[data-contract='DATA.restore_version']").click();
    await page.waitForFunction(() => localStorage.getItem("gtm.replacing") === "copy", null, { timeout: 45_000 });
    await page.close({ runBeforeUnload: false });

    const next = await open(context);
    expect(await profile(next)).toEqual(saved);
    expect(await next.evaluate(() => localStorage.getItem("gtm.replacing"))).toBeNull();
  });

  test("Google Drive being down never starts a founder over: nothing is saved over the backup, and the work comes back later", async ({ context, browser }) => {
    const google = new GoogleCloud();
    await google.install(context);
    const first = await startSetup(context);
    const saved = await profile(first);
    await go(first, "/data");
    await backedUp(first);
    const count = google.backups().length;

    const other = await browser.newContext();
    await google.install(other);
    google.driveDown = true;
    const page = await open(other);
    await signIn(page);
    await page.waitForURL(/\/setup/);
    await waitForStorage(page);
    expect(google.backups()).toHaveLength(count);
    google.driveDown = false;
    await page.reload();
    await expect(page.getByText(/Your work is back on this device/)).toBeVisible({ timeout: 45_000 });
    await waitForStorage(page);
    expect(await profile(page)).toEqual(saved);
    await other.close();
  });
});
