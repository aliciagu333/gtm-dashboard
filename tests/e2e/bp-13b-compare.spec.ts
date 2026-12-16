import { test, expect } from "@playwright/test";
import { gotoApp, type E2EConfig } from "./_support";
import { openDrill, drill, rows, tableCounts, signedIn, DANA, LEE } from "../drills/_support";

// BP-13b DATA.compare (DB-110, D482), Tier 1 (DATA prefix): when the newest Drive backup came from
// another device and this browser holds newer work, nothing is restored over it and LaunchNotes
// offers Compare. Compare only shows both change counts; it writes nothing and restores nothing.
// Screen AND browser database (BR-2). Uses the drill fakes (fake Drive and Gmail, test-only).

test.describe("Launch notes: Compare (BP-13b, DB-110)", () => {
  test("@ctl:DATA.compare shows this device's and the backup's change counts; nothing is restored or written", async ({ page }) => {
    await openDrill(page);
    await drill(page, "queue", DANA, "bcompare-a");
    expect((await drill<{ ok: boolean }>(page, "backupNow")).ok).toBe(true);
    await drill(page, "queue", LEE, "bcompare-b");
    const sends = await rows(page, "select id from sends order by id");
    // Another device's backup is now the newest, written from an older version than this browser holds.
    // The launch note is the signal here (WebKit marks storage ready only after later startup work).
    const clean = await gotoApp(page, "/", { ...signedIn, drill: true, drillNewestBackupFromDevice: "phone", drillNewestBackupBehindBy: 1 } as unknown as E2EConfig);
    await expect(page.getByText(/newer work than your newest backup/)).toBeVisible({ timeout: 60_000 });
    await page.waitForFunction(() => !!(window as unknown as { __GTM_DRILL__?: unknown }).__GTM_DRILL__, null, { timeout: 30_000 });
    const before = await tableCounts(page, ["sends", "audit_log", "settings_local"]);
    const compare = page.locator("[data-contract='DATA.compare']");
    await expect(compare).toBeVisible();
    await compare.click(); // @ctl:DATA.compare
    await expect(page.getByText(/This device: \d+ changes\. Newest backup \(from phone\): \d+ changes\./)).toBeVisible();
    await expect(page.getByText(/Restored from backup/)).toHaveCount(0);
    expect(await rows(page, "select id from sends order by id")).toEqual(sends);
    expect(await tableCounts(page, ["sends", "audit_log", "settings_local"])).toEqual(before);
    await compare.click(); // closes again
    await expect(page.getByText(/Newest backup \(from phone\)/)).toHaveCount(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
