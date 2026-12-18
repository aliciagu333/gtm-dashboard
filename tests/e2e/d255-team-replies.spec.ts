import { test, expect } from "@playwright/test";
import { gotoReplies, readDb, DANA } from "./_replies";

// D255: replies are approved by the Owner only (SCREENS_SPEC §0, GUARDRAILS: only the workspace
// Owner approves sends, every reply). The reply actions on Today run as the signed-in role, so an
// Admin's Approve is refused and writes nothing; a Viewer sees who replied but not the reply.
test.describe("Replies by role (D255)", () => {
  test("an Admin's Approve reply is refused and records no approval", async ({ page }) => {
    // "/?" waits for storage, not the deck (an Admin has no deck).
    await gotoReplies(page, "/?", { aiSorting: true, seedReplies: [DANA], team: { as: "admin", members: true } } as never);
    await page.getByRole("button", { name: /Review reply/ }).first().click();
    await expect(page.getByText(/We think they mean/)).toBeVisible();
    await page.locator("[data-contract='REPLY.approve']").click();
    await expect(page.getByText(/Reply approved/)).toHaveCount(0);
    const a = await readDb<{ n: number }>(page, "select count(*)::int as n from approvals where subject_type = 'reply'");
    expect(a[0].n).toBe(0);
    const d = await readDb<{ n: number }>(page, "select count(*)::int as n from reply_drafts where status = 'approved'");
    expect(d[0].n).toBe(0);
  });

  test("a Viewer sees who replied, 'Content private', and no reply card", async ({ page }) => {
    await gotoReplies(page, "/?reply=any", { aiSorting: true, seedReplies: [DANA], team: { as: "viewer", members: true } } as never);
    const needs = page.getByRole("region", { name: "Needs you" });
    await expect(needs.getByText(/Dana Reyes, Brightwell Freight/)).toBeVisible();
    await expect(needs.getByText("Content private")).toBeVisible();
    await expect(page.getByRole("button", { name: /Review reply/ })).toHaveCount(0);
    await expect(page.getByText(DANA.text)).toHaveCount(0);
    await expect(page.locator("[data-contract='REPLY.approve']")).toHaveCount(0);
  });

  test("on the Replies page an Admin's Approve reply is refused too", async ({ page }) => {
    await gotoReplies(page, "/replies", { aiSorting: true, seedReplies: [DANA], team: { as: "admin", members: true } } as never);
    await page.getByRole("button", { name: /Review reply/ }).first().click();
    await expect(page.getByText(/We think they mean/)).toBeVisible();
    await page.locator("[data-contract='REPLY.approve']").click();
    await expect(page.getByText(/Reply approved/)).toHaveCount(0);
    const a = await readDb<{ n: number }>(page, "select count(*)::int as n from approvals where subject_type = 'reply'");
    expect(a[0].n).toBe(0);
  });
});
