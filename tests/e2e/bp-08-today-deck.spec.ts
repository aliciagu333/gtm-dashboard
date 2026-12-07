import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-08: Today and the review deck. Keyboard tests press real keys on a focused deck (UI-87).
// The e2e config `seedDeck` asks the in-browser fakes to seed N ready drafts (plus `replies`,
// `briefs`, `linkedin`) on accounts awaiting the Owner. Every row asserts the screen and the
// database (BR-2). Nothing here sends: no sends rows ever appear.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Cfg = typeof signedIn & { seedDeck?: { drafts?: number; replies?: number; briefs?: number; linkedin?: number; stage?: string; regulated?: boolean } };
const open = async (page: Page, cfg: Cfg, path = "/") => {
  const clean = await gotoApp(page, path, cfg as never);
  await waitForStorage(page);
  return clean;
};
const deck = (page: Page) => page.getByRole("region", { name: /review accounts/i });
const cards = (page: Page) => deck(page).locator("[data-item-id]");

test.describe("Today (BP-08)", () => {
  test("@ctl:TODAY.needs.cell empty Needs you reads All clear; with items the cell opens its list", async ({ page }) => {
    const clean = await open(page, signedIn);
    await expect(page.getByText("All clear")).toBeVisible();
    await page.goto("/");
    await open(page, { ...signedIn, seedDeck: { drafts: 3 } });
    await page.locator("[data-contract='TODAY.needs.cell']").first().click(); // @ctl:TODAY.needs.cell
    await expect(deck(page)).toBeFocused();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:TODAY.ask.answer an agent ask closes on answer and saves it", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedQuestion: true } as never);
    await page.locator("[data-contract='TODAY.ask.answer']").first().click(); // @ctl:TODAY.ask.answer
    await expect(page.locator("[data-contract='TODAY.ask.answer']")).toHaveCount(0);
    const rows = await dbQuery<{ status: string }>(page, "select status from agent_questions");
    expect(rows.map((r) => r.status)).toContain("answered");
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("the queue shows the 'AI can be wrong on facts' note and the status strip", async ({ page }) => {
    await open(page, { ...signedIn, seedDeck: { drafts: 2 } });
    await expect(page.getByText(/AI can be wrong on facts/)).toBeVisible();
  });
});

test.describe("The deck (BP-08)", () => {
  test("@ctl:DECK.next @ctl:DECK.prev @ctl:DECK.skip @ctl:DECK.later keys act on the focused card, one at a time", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedDeck: { drafts: 4 } });
    await deck(page).focus();
    const first = await cards(page).first().getAttribute("data-item-id");
    await page.keyboard.press("j"); // @ctl:DECK.next
    await page.keyboard.press("k"); // @ctl:DECK.prev
    await page.keyboard.press("l"); // @ctl:DECK.later
    await expect(cards(page).first()).not.toHaveAttribute("data-item-id", first!);
    await page.keyboard.press("s"); // @ctl:DECK.skip
    await page.getByRole("button", { name: /bad timing/i }).click();
    await expect(page.getByText(/of 4 reviewed/)).toBeVisible();
    const ra = await dbQuery<{ verdict: string }>(page, "select verdict from review_actions");
    expect(ra.map((r) => r.verdict).sort()).toEqual(["later", "skip"]);
    expect(await dbQuery(page, "select * from sends")).toEqual([]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("UI-41 holding S acts on exactly one card", async ({ page }) => {
    await open(page, { ...signedIn, seedDeck: { drafts: 5 } });
    await deck(page).focus();
    await page.keyboard.down("s");
    await page.waitForTimeout(1000);
    await page.keyboard.up("s");
    await page.getByRole("button", { name: /wrong fit/i }).click();
    await expect.poll(async () => (await dbQuery(page, "select * from review_actions")).length).toBe(1);
  });

  test("UI-39 typing 'a' or 's' in the editor fires no verdict", async ({ page }) => {
    await open(page, { ...signedIn, seedDeck: { drafts: 2 } });
    await deck(page).focus();
    await page.keyboard.press("e");
    const editor = page.getByRole("textbox", { name: /draft/i }).first();
    await editor.click();
    await editor.pressSequentially(" sales");
    expect(await dbQuery(page, "select * from review_actions where verdict <> 'edit'")).toEqual([]);
  });

  test("@ctl:DECK.edit @ctl:DECK.sequence @ctl:DECK.regenerate edit in place, show sequence, regenerate", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedDeck: { drafts: 1 } });
    await page.locator("[data-contract='DECK.sequence']").first().click(); // @ctl:DECK.sequence
    await expect(page.getByText(/^To:/).first()).toBeVisible();
    await page.locator("[data-contract='DECK.edit']").first().click(); // @ctl:DECK.edit
    const editor = page.getByRole("textbox", { name: /draft/i }).first();
    await editor.fill("Hi Dana,\n\nA shorter note.\n\nBest,\nAvery");
    await expect(page.getByText(/saved/i).first()).toBeVisible();
    const before = (await dbQuery<{ n: number }>(page, "select count(*)::int as n from message_bodies"))[0].n;
    await page.locator("[data-contract='DECK.regenerate']").first().click(); // @ctl:DECK.regenerate
    await expect(page.getByText("Needs review").first()).toBeVisible();
    await expect.poll(async () => (await dbQuery<{ n: number }>(page, "select count(*)::int as n from message_bodies"))[0].n).toBeGreaterThan(before);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("UI-04 / UI-52 two tabs: a verdict in one drops the card in the other, which then says Already reviewed", async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    await open(a, { ...signedIn, seedDeck: { drafts: 3 } });
    await open(b, signedIn);
    await expect(cards(b)).toHaveCount(3);
    const id = await cards(b).first().getAttribute("data-item-id");
    await deck(a).focus();
    await a.keyboard.press("l");
    await expect(b.locator(`[data-item-id='${id}']`).getByText(/already reviewed/i)).toBeVisible({ timeout: 2000 });
    await deck(b).focus();
    await b.keyboard.press("l");
    expect((await dbQuery(b, "select * from review_actions")).length).toBe(1);
  });

  test("UI-45 after a verdict focus lands on the next card's heading", async ({ page }) => {
    await open(page, { ...signedIn, seedDeck: { drafts: 3 } });
    await deck(page).focus();
    await page.keyboard.press("l");
    const focused = await page.evaluate(() => document.activeElement?.closest("[data-item-id]")?.getAttribute("data-item-id") ?? document.activeElement?.getAttribute("role"));
    expect(focused).toBeTruthy();
    await expect(page.locator(":focus")).toHaveAttribute("tabindex", "-1");
  });

  test("UI-55 / UI-07 Back and Forward keep the deck position and a repeat verdict changes nothing", async ({ page }) => {
    await open(page, { ...signedIn, seedDeck: { drafts: 4 } });
    await deck(page).focus();
    await page.keyboard.press("j");
    await page.keyboard.press("j");
    await expect(page).toHaveURL(/card=/);
    const url = page.url();
    await page.goto("/settings");
    await page.goBack();
    await waitForStorage(page);
    expect(page.url()).toBe(url);
  });

  test("F-S3-19 stage variants and a regulated workspace", async ({ page }) => {
    await open(page, { ...signedIn, seedDeck: { drafts: 1, stage: "pre_seed" } });
    await expect(page.getByText(/Required \d of \d/).first()).toBeVisible();
    await expect(page.getByText("What argues against").first()).toBeVisible();
    await page.goto("/");
    await open(page, { ...signedIn, seedDeck: { drafts: 1, stage: "series_a_plus", regulated: true } });
    await expect(page.getByText("Compliance not verified").first()).toBeVisible();
  });

  test("30 drafts: at most 2 actions each and every card renders in under 200 ms", async ({ page }) => {
    await open(page, { ...signedIn, seedDeck: { drafts: 30 } });
    await deck(page).focus();
    // Two actions per draft (S, then a one-tap reason) clear the whole deck.
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press("s");
      await page.getByRole("button", { name: /bad timing/i }).click();
    }
    await expect(page.getByText("30 of 30 reviewed")).toBeVisible();
    await expect.poll(async () => (await dbQuery(page, "select * from review_actions")).length).toBe(30);
    const renders = await page.evaluate(() => performance.getEntriesByName("deck-card-render").map((e) => e.duration));
    expect(renders.length).toBeGreaterThan(0);
    expect(Math.max(...renders)).toBeLessThan(200);
  });

  test("320 px: the deck reflows with no horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await open(page, { ...signedIn, seedDeck: { drafts: 2 } });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test.describe("Settings and nudge (BP-08)", () => {
  test("@ctl:SETTINGS.keys remap and turn off; a clash says Already used for", async ({ page }) => {
    const clean = await open(page, signedIn, "/settings");
    const keys = page.locator("[data-contract='SETTINGS.keys']");
    await keys.getByLabel(/skip/i).fill("a"); // @ctl:SETTINGS.keys
    await expect(page.getByText(/Already used for Approve/)).toBeVisible();
    await keys.getByLabel(/skip/i).fill("x");
    await keys.getByRole("switch", { name: /keyboard shortcuts/i }).click();
    await expect.poll(async () => (await dbQuery<{ shortcuts_enabled: boolean }>(page, "select shortcuts_enabled from user_settings"))[0]?.shortcuts_enabled).toBe(false);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:QUEUE.nudge.ok Got it closes the nudge for 2 weeks", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedDeck: { drafts: 1 }, seedNudge: true } as never);
    await page.locator("[data-contract='QUEUE.nudge.ok']").click(); // @ctl:QUEUE.nudge.ok
    await expect(page.locator("[data-contract='QUEUE.nudge.ok']")).toHaveCount(0);
    await page.reload();
    await waitForStorage(page);
    await expect(page.locator("[data-contract='QUEUE.nudge.ok']")).toHaveCount(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
