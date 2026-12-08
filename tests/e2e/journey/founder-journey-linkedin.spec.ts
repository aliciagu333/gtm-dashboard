import { test, expect } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage } from "../_support";

/**
 * Founder journey, step 7 (BP-14, Tier 2 journey step, D197): an approved account's LinkedIn
 * message waits on Today → "LinkedIn to send" → Open list → "Copy message and open LinkedIn" →
 * the founder pastes and presses Send on LinkedIn themselves → "Mark sent". The database holds
 * the step as marked_sent, the copied and marked_sent log rows, and no email send.
 *
 * It needs BP-07's sequence tables, so it lives in its own file listed in tests/ci-exclusions.json
 * `needsProvider` and runs on main once BP-07 is passing; fold it into founder-journey.spec.ts
 * then (D499). The clipboard and window.open are recorded in the page, so no tab opens and
 * nothing reaches LinkedIn on any engine.
 */
const founder = { autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" } as const;

test.describe("founder journey", () => {
  test("LinkedIn step: copy, open, press Send yourself, mark sent; the database records it (BP-14)", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __li: string[] };
      w.__li = [];
      const clip = { writeText: (t: string) => (w.__li.push(`clipboard:${t.slice(0, 8)}`), Promise.resolve()) };
      Object.defineProperty(navigator, "clipboard", { configurable: true, get: () => clip });
      window.open = ((url?: string | URL) => (w.__li.push(`open:${String(url)}`), {} as Window)) as typeof window.open;
    });
    const cfg = { ...founder, seedLinkedIn: { statuses: ["approved"] } } as Parameters<typeof gotoApp>[2];
    const clean = await gotoApp(page, "/", cfg);
    await waitForStorage(page);
    const needs = page.getByRole("region", { name: /needs you/i });
    await expect(needs.getByText("LinkedIn to send")).toBeVisible();
    await waitForStorage(page);
    await page.goto("/linkedin");
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: "LinkedIn to send" })).toBeVisible();
    await page.getByRole("button", { name: "Copy message and open LinkedIn" }).click();
    await expect(page.getByRole("status")).toContainText("press Send");
    await page.getByRole("button", { name: "Mark sent" }).click();
    await expect(page.getByRole("button", { name: /^undo$/i })).toBeVisible();

    const rec = await page.evaluate(() => (window as unknown as { __li: string[] }).__li);
    expect(rec[0]).toMatch(/^clipboard:/);
    expect(rec[1]).toMatch(/^open:https:\/\/www\.linkedin\.com\/in\//);
    const steps = await dbQuery<{ status: string }>(page, "select status from sequence_steps where channel = 'linkedin_message'");
    expect(steps.map((s) => s.status)).toEqual(["marked_sent"]);
    const acts = await dbQuery<{ action: string }>(page, "select action from linkedin_actions order by created_at");
    expect(acts.map((a) => a.action)).toEqual(["copied", "marked_sent"]);
    expect(await dbQuery(page, "select * from sends")).toEqual([]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
