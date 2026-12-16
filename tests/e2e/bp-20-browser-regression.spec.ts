import { test, expect, type Page } from "@playwright/test";
import { gotoLearning, readDb, n, SKELETON, type Bp28Seed, type SeedProposal } from "./_learning";

// BP-20 follow-up (D557), Tier 1: Approve on an improvement proposal runs BP-20's recorded
// regression set in this browser (no e2e outcome fixture: the real replay). A change that leaves
// the prompts alone passes and can be approved; a prompt change needs a live run the browser
// doesn't make, so Approve stays disabled with the reason. Screen AND browser database (BR-2).

const REAL_SKELETON: SeedProposal = { ...SKELETON, regression: undefined };
const PROMPT_CHANGE: SeedProposal = {
  bucket: "processes",
  title: "Shorter drafting prompt",
  configKey: "prompts",
  diff: [{ path: "prompts.drafter", before: "Write a short first email.", after: "Write a very short first email." }],
  evidence: "Drafts over 120 words were rejected 6 times last week",
};

async function lessons(page: Page, seed: Bp28Seed) {
  const clean = await gotoLearning(page, "/accounts", seed);
  await page.getByRole("tab", { name: /Lessons/ }).click();
  return clean;
}
const card = (page: Page, title: string) => page.getByRole("region", { name: title });

test.describe("Approve runs the recorded safety check in the browser (BP-20 follow-up, D557)", () => {
  test("@ctl:PROPOSAL.approve a skeleton change passes the replay; approving starts the canary with the replay's run id", async ({ page }) => {
    const clean = await lessons(page, { proposals: [REAL_SKELETON] });
    const c = card(page, REAL_SKELETON.title);
    const approve = c.locator("[data-contract='PROPOSAL.approve']");
    await expect(approve).toBeEnabled();
    await approve.click(); // @ctl:PROPOSAL.approve
    await expect(c.getByText(/canary/i)).toBeVisible();
    const p = await readDb<{ status: string; regression_run_id: string }>(page, "select status, regression_run_id from proposals where config_key = 'skeletons'");
    expect(p).toHaveLength(1);
    expect(p[0].status).toBe("canary");
    expect(p[0].regression_run_id).toMatch(/^e10-replay-/);
    expect(await n(page, "select 1 from config_changelog where config_key = 'skeletons'")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:PROPOSAL.approve a prompt change keeps Approve disabled with the reason; nothing changes", async ({ page }) => {
    const clean = await lessons(page, { proposals: [PROMPT_CHANGE] });
    const c = card(page, PROMPT_CHANGE.title);
    await expect(c.locator("[data-contract='PROPOSAL.approve']")).toBeDisabled();
    await expect(c.getByText(/fresh run of the AI model/i)).toBeVisible();
    expect(await n(page, "select 1 from proposals where status = 'proposed' and regression_run_id is null")).toBe(1);
    expect(await n(page, "select 1 from config_changelog")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
