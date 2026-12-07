import { test, expect, type Page } from "@playwright/test";
import { gotoLearning, readDb, n, snapshotCounts, SKELETON, IDEA, type Bp28Seed } from "./_learning";

// BP-28: improvement proposals, the "What changed" changelog and badge, and the variant detail
// (F-S7-04, F-S7-06, F-S7-07, F-S7-08). Proposals, the changelog and variant detail live on
// Accounts → Lessons (BP-19's tab); the badge sits on a draft on Today. One test per
// interaction-contract row, each asserting the screen AND the browser database (BR-2). v1: every
// control is the Owner's (D118). Nothing here sends; an idea is copied, never applied.

async function lessons(page: Page, seed: Bp28Seed) {
  const clean = await gotoLearning(page, "/accounts", seed);
  await page.getByRole("tab", { name: /Lessons/ }).click();
  return clean;
}
const card = (page: Page, title: string) => page.getByRole("region", { name: title });

test.describe("Accounts → Lessons: improvement proposals (BP-28, F-S7-06)", () => {
  test("@ctl:PROPOSAL.approve Approve with a passing suite starts the canary: version, canary, changelog and audit rows", async ({ page }) => {
    const clean = await lessons(page, { proposals: [SKELETON] });
    const c = card(page, SKELETON.title);
    const approve = c.locator("[data-contract='PROPOSAL.approve']");
    await expect(approve).toBeEnabled();
    const audit0 = await n(page, "select 1 from audit_log");
    await approve.click(); // @ctl:PROPOSAL.approve
    await expect(c.getByText(/canary/i)).toBeVisible();
    await expect(c.getByText(/20%/)).toBeVisible();
    const p = await readDb<{ status: string; from_version: number; to_version: number }>(page, "select status, from_version, to_version from proposals where config_key = 'skeletons'");
    expect(p).toEqual([{ status: "canary", from_version: 1, to_version: 2 }]);
    expect(await n(page, "select 1 from config_changelog where version = 2 and config_key = 'skeletons'")).toBe(1);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:PROPOSAL.approve a failing regression suite disables Approve with the reason; nothing changes", async ({ page }) => {
    const clean = await lessons(page, { proposals: [{ ...SKELETON, regression: "fail" }] });
    const c = card(page, SKELETON.title);
    await expect(c.locator("[data-contract='PROPOSAL.approve']")).toBeDisabled();
    await expect(c.getByText(/regression|checks? failed|cases changed/i)).toBeVisible();
    expect(await n(page, "select 1 from proposals where status = 'proposed'")).toBe(1);
    expect(await n(page, "select 1 from config_changelog")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:PROPOSAL.approve over the cost cap: the live cost shows first and Approve stays disabled", async ({ page }) => {
    await lessons(page, { proposals: [{ ...SKELETON, regression: "over_cost_cap" }] });
    const c = card(page, SKELETON.title);
    await expect(c.locator("[data-contract='PROPOSAL.approve']")).toBeDisabled();
    await expect(c.getByText(/cost cap/i)).toBeVisible();
    expect(await n(page, "select 1 from proposals where status = 'proposed'")).toBe(1);
  });

  test("@ctl:PROPOSAL.decline Decline closes the proposal with an audit row and no new version", async ({ page }) => {
    const clean = await lessons(page, { proposals: [SKELETON] });
    const c = card(page, SKELETON.title);
    const configs0 = await n(page, "select 1 from agent_configs");
    const audit0 = await n(page, "select 1 from audit_log");
    await c.locator("[data-contract='PROPOSAL.decline']").click(); // @ctl:PROPOSAL.decline
    await expect(c.getByText(/Declined/)).toBeVisible();
    expect(await n(page, "select 1 from proposals where status = 'declined'")).toBe(1);
    expect(await n(page, "select 1 from agent_configs")).toBe(configs0);
    expect(await n(page, "select 1 from config_changelog")).toBe(0);
    expect(await n(page, "select 1 from audit_log")).toBe(audit0 + 1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:PROPOSAL.diff Show the change expands the diff and evidence and writes nothing", async ({ page }) => {
    const clean = await lessons(page, { proposals: [SKELETON] });
    const c = card(page, SKELETON.title);
    const before = await snapshotCounts(page);
    await c.locator("[data-contract='PROPOSAL.diff']").click(); // @ctl:PROPOSAL.diff
    await expect(c.getByText("90")).toBeVisible();
    await expect(c.getByText("60")).toBeVisible();
    await expect(c.getByText(SKELETON.evidence)).toBeVisible();
    expect(await snapshotCounts(page)).toEqual(before);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:PROPOSAL.queued a second proposal on the same prompt says why it waits; only one canary runs", async ({ page }) => {
    const second = { ...SKELETON, bucket: "audits" as const, title: "Lead with the proof point", diff: [{ path: "skeletons.A.opening", before: "question", after: "proof" }] };
    const clean = await lessons(page, { applied: { title: SKELETON.title }, proposals: [second] });
    const c = card(page, second.title);
    const before = await snapshotCounts(page);
    await c.locator("[data-contract='PROPOSAL.queued']").click(); // @ctl:PROPOSAL.queued
    await expect(c.getByText(`Queued behind ${SKELETON.title}`)).toBeVisible();
    await expect(c.getByText(/two changes at once|one change at a time/i)).toBeVisible();
    expect(await n(page, "select 1 from proposals where status = 'canary' and config_key = 'skeletons'")).toBe(1);
    expect(await snapshotCounts(page)).toEqual(before);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:PROPOSAL.idea Copy this idea copies the text; nothing is applied, sent or written", async ({ page, context, browserName }) => {
    if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const clean = await lessons(page, { proposals: [IDEA] });
    const c = card(page, IDEA.title);
    await expect(c.locator("[data-contract='PROPOSAL.approve']")).toHaveCount(0);
    const before = await snapshotCounts(page);
    await c.locator("[data-contract='PROPOSAL.idea']").click(); // @ctl:PROPOSAL.idea
    await expect(c.getByText(/Copied/)).toBeVisible();
    if (browserName === "chromium") expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(IDEA.title);
    expect(await snapshotCounts(page)).toEqual(before);
    expect(await n(page, "select 1 from proposals where bucket = 'features' and status = 'proposed'")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("What changed (BP-28, F-S7-07)", () => {
  test("@ctl:CHANGELOG.open the changelog lists versions with dates and reasons and writes nothing", async ({ page }) => {
    const clean = await lessons(page, { applied: { title: SKELETON.title } });
    const before = await snapshotCounts(page);
    await page.locator("[data-contract='CHANGELOG.open']").click(); // @ctl:CHANGELOG.open
    const log = page.getByRole("list", { name: /What changed/ });
    await expect(log.getByText(SKELETON.title)).toBeVisible();
    await expect(log.getByText(/Version 2/)).toBeVisible();
    const rows = await readDb<{ version: number }>(page, "select version from config_changelog");
    expect(rows).toEqual([{ version: 2 }]);
    expect(await snapshotCounts(page)).toEqual(before);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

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

test.describe("Variant detail (BP-28, F-S7-08)", () => {
  test("@ctl:VARIANT.open shows n, the 90% range and the segment; writes nothing", async ({ page }) => {
    const clean = await lessons(page, { variants: [{ id: "B", segment: "Finance leads, 20–50 people", trials: 41, positives: 6 }] });
    const before = await snapshotCounts(page);
    await page.locator("[data-contract='VARIANT.open']").first().click(); // @ctl:VARIANT.open
    const d = page.getByRole("dialog", { name: /Variant B/ });
    await expect(d.getByText(/6 of 41/)).toBeVisible();
    await expect(d.getByText(/Finance leads, 20–50 people/)).toBeVisible();
    await expect(d.getByText(/90%/)).toBeVisible();
    expect(await snapshotCounts(page)).toEqual(before);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:VARIANT.open a variant with too little data says Too early to tell, with counts and no point percentage", async ({ page }) => {
    await lessons(page, { variants: [{ id: "C", segment: "Ops leads", trials: 12, positives: 1 }] });
    await page.locator("[data-contract='VARIANT.open']").first().click();
    const d = page.getByRole("dialog", { name: /Variant C/ });
    await expect(d.getByText(/Too early to tell/)).toBeVisible();
    await expect(d.getByText(/1 of 12/)).toBeVisible();
    await expect(d.getByText(/\d+(\.\d+)?%/)).toHaveCount(0);
  });
});
