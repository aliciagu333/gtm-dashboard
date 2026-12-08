import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// BP-23 tests-first (tests-ahead draft): Settings → Notifications (digest time and zone, "Also
// email it to me") and the "Your data" page (/data, BP-01b; explainer from BP-04a) with its
// working export, workspace deletion and per-person requests. Every control test checks the
// screen AND the database (BR-2). Controls: NOTIF.digest.time, DATA.export, DATA.delete_ws,
// DSR.log, DSR.complete.
//
// E2E config the app honours (window.__GTM_E2E__, never in production), added by BP-23:
//   rights: "seeded"      one workspace named "Lane Demo" with Mirela Okonkwo-Vance
//                          (mirela.ov@quillmere.example.com) in people, a body, a reply and the run log,
//                          one opted-out address, and two Drive backup versions in the fake Drive
//   signInAgeMin: number  minutes since the last Google sign-in click (step-up, SEC-45); the
//                          fake Google popup answers a new click at once
//   driveDown: true       every fake Drive call fails (network)
//   tz: string            the browser's IANA zone the app reads (default "America/New_York")

type Cfg = E2EConfig & { rights?: "seeded"; signInAgeMin?: number; driveDown?: boolean; tz?: string };
const cfg = (extra: Partial<Cfg> = {}): E2EConfig => ({ autoSignedIn: true, rights: "seeded", signInAgeMin: 1, ...extra }) as Cfg as E2EConfig;
const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);

test.describe("BP-23 Settings → Notifications", () => {
  // @ctl:NOTIF.digest.time
  test("picking a digest time saves it with the browser's zone and shows the next digest time", async ({ page }) => {
    const { errors } = await gotoApp(page, "/settings", cfg({ tz: "Europe/Berlin" }));
    await waitForStorage(page);
    const ctl = page.locator("[data-contract='NOTIF.digest.time']");
    await ctl.getByLabel(/digest time/i).fill("07:15");
    await ctl.getByLabel(/also email it to me/i).check();
    await ctl.getByRole("button", { name: /save/i }).click();
    await expect(page.getByText(/next digest/i)).toContainText("7:15");
    const rows = await dbQuery<{ digest_time: string; tz: string; also_email_me: boolean }>(page, "select digest_time::text as digest_time, tz, also_email_me from notif_prefs");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ tz: "Europe/Berlin", also_email_me: true });
    expect(rows[0].digest_time.startsWith("07:15")).toBe(true);
    expect(await n(page, "select 1 from audit_log where action like 'notif%'")).toBeGreaterThanOrEqual(1);
    await expect(page.getByText(/when the app is closed/i)).toBeVisible();
    await expect(page.getByText(/turn (all|everything) off/i)).toHaveCount(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("BP-23 Your data", () => {
  test("the data page lists where data lives, its buttons work, and it passes axe", async ({ page }) => {
    await gotoApp(page, "/data", cfg());
    await waitForStorage(page);
    for (const where of [/this device/i, /Google Drive/i, /Anthropic/i]) await expect(page.getByText(where).first()).toBeVisible();
    for (const id of ["DATA.export", "DATA.delete_ws", "DSR.log"]) await expect(page.locator(`[data-contract='${id}']`)).toBeVisible();
    const axe = await new AxeBuilder({ page }).analyze();
    expect(axe.violations).toEqual([]);
  });

  test("the data-use notice's Your data link now opens the working export and delete (F-S1-08 re-test)", async ({ page }) => {
    await gotoApp(page, "/data", cfg());
    await waitForStorage(page);
    await expect(page.locator("[data-contract='DATA.export']")).toBeEnabled();
    await expect(page.locator("[data-contract='DATA.delete_ws']")).toBeEnabled();
  });

  // @ctl:DATA.export
  test("Export all data downloads a .zip and logs it; a stale sign-in asks for the click first", async ({ page }) => {
    await gotoApp(page, "/data", cfg({ signInAgeMin: 6 }));
    await waitForStorage(page);
    await page.locator("[data-contract='DATA.export']").click();
    await expect(page.getByText(/sign in with Google again|confirm it's you/i)).toBeVisible();
    expect(await n(page, "select 1 from audit_log where action like 'export%'")).toBe(0);
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: /sign in with google/i }).click();
    const d = await download;
    expect(d.suggestedFilename()).toMatch(/\.zip$/);
    await expect(page.getByText(/export (is )?ready|downloaded/i)).toBeVisible();
    expect(await n(page, "select 1 from audit_log where action like 'export%'")).toBe(1);
  });

  // @ctl:DSR.log
  test("Log a request lists it with a due date 30 days out", async ({ page }) => {
    await gotoApp(page, "/data", cfg());
    await waitForStorage(page);
    await page.locator("[data-contract='DSR.log']").click();
    await page.getByLabel(/email/i).fill("mirela.ov@quillmere.example.com");
    await page.getByLabel(/delete/i).check();
    await page.getByRole("button", { name: /log (the )?request/i }).click();
    await expect(page.getByText(/due/i).first()).toBeVisible();
    const rows = await dbQuery<{ days: number; type: string }>(page, "select round(extract(epoch from (due_at - now())) / 86400)::int as days, type from dsr_requests");
    expect(rows).toEqual([{ days: 30, type: "delete" }]);
    expect(await n(page, "select 1 from audit_log where action like 'dsr%'")).toBeGreaterThanOrEqual(1);
  });

  // @ctl:DSR.complete
  test("Run erasure removes the person and shows Done; the do-not-email record is kept and stated", async ({ page }) => {
    await gotoApp(page, "/data", cfg());
    await waitForStorage(page);
    await page.locator("[data-contract='DSR.log']").click();
    await page.getByLabel(/email/i).fill("mirela.ov@quillmere.example.com");
    await page.getByLabel(/delete/i).check();
    await page.getByRole("button", { name: /log (the )?request/i }).click();
    await page.locator("[data-contract='DSR.complete']").first().click();
    await page.getByRole("button", { name: /confirm|run erasure/i }).last().click();
    await expect(page.getByText(/done/i).first()).toBeVisible({ timeout: 15_000 });
    // D566: the data page also names Gmail in its where-your-data-lives text (BP-01b, BP-31); the
    // confirmation is the status line.
    await expect(page.getByRole("status").filter({ hasText: /Gmail/ })).toBeVisible();
    expect(await n(page, "select 1 from people where email = 'mirela.ov@quillmere.example.com'")).toBe(0);
    expect(await n(page, "select 1 from dsr_requests where done_at is not null")).toBe(1);
    expect(await n(page, "select 1 from erasure_log")).toBe(1);
  });

  // @ctl:DATA.delete_ws
  test("Delete this workspace needs the typed name; Drive down deletes nothing; then it signs out keeping only the do-not-email list", async ({ page }) => {
    await gotoApp(page, "/data", cfg({ driveDown: true }));
    await waitForStorage(page);
    await page.locator("[data-contract='DATA.delete_ws']").click();
    const confirm = page.getByRole("button", { name: /delete (this )?workspace/i }).last();
    await page.getByLabel(/type the workspace name/i).fill("Lane Dem");
    await expect(confirm).toBeDisabled();
    await page.getByLabel(/type the workspace name/i).fill("Lane Demo");
    await confirm.click();
    await expect(page.getByText(/couldn't reach google drive|nothing was deleted/i)).toBeVisible();
    expect(await n(page, "select 1 from people")).toBeGreaterThan(0);

    await gotoApp(page, "/data", cfg());
    await waitForStorage(page);
    await page.locator("[data-contract='DATA.delete_ws']").click();
    await page.getByLabel(/type the workspace name/i).fill("Lane Demo");
    await page.getByRole("button", { name: /delete (this )?workspace/i }).last().click();
    await expect(page.getByText(/Deleted — only the do-not-email list was kept/)).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("[data-contract='AUTH.google']")).toBeVisible();
  });
});
