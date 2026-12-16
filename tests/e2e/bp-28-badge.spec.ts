import { test, expect } from "@playwright/test";
import { gotoLearning, readDb, snapshotCounts, SKELETON } from "./_learning";

// BP-28 "What changed" badge on a Today draft (F-S7-07), moved unchanged from
// bp-28-learning-extras.spec.ts (D616): drafts and message_bodies come with BP-07/BP-08, so this
// file is in tests/ci-exclusions.json under needsProvider BP-08 until they merge.

test.describe("What changed (BP-28, F-S7-07)", () => {
  test("@ctl:BADGE.open a draft under the new version shows the badge and opens its lesson; an older draft shows none", async ({ page }) => {
    const clean = await gotoLearning(page, "/", { applied: { title: SKELETON.title } });
    const versions = await readDb<{ config_version: number }>(page, "select distinct config_version from message_bodies order by 1");
    expect(versions.map((v) => v.config_version)).toEqual([1, 2]);
    const affected = page.locator("[data-config-version='2']").first();
    const older = page.locator("[data-config-version='1']").first();
    await expect(older.locator("[data-contract='BADGE.open']")).toHaveCount(0);
    const before = await snapshotCounts(page);
    await affected.locator("[data-contract='BADGE.open']").click(); // @ctl:BADGE.open
    await expect(page.getByRole("dialog", { name: /What changed/ }).getByText(SKELETON.title)).toBeVisible();
    expect(await snapshotCounts(page)).toEqual(before);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
