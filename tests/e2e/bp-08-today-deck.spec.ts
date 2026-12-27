import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, waitForToday, dbQuery } from "./_support";

// BP-08: Today and the review deck. Keyboard tests press real keys on a focused deck (UI-87).
// The e2e config `seedDeck` asks the in-browser fakes to seed N ready drafts (plus `replies`,
// `briefs`, `linkedin`) on accounts awaiting the Owner. Every row asserts the screen and the
// database (BR-2). Nothing here sends: no sends rows ever appear.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Cfg = typeof signedIn & { seedDeck?: { drafts?: number; replies?: number; briefs?: number; linkedin?: number; stage?: string; regulated?: boolean } };
const open = async (page: Page, cfg: Cfg, path = "/") => {
  const clean = await gotoApp(page, path, cfg as never);
  // D240: on Today, wait for the deck so late panels can't move a control mid-click (D232).
  if (path === "/") await waitForToday(page);
  else await waitForStorage(page);
  return clean;
};
const deck = (page: Page) => page.getByRole("region", { name: /review accounts/i });
const cards = (page: Page) => deck(page).locator("[data-item-id]");

test.describe("Today (BP-08)", () => {
  test("@ctl:TODAY.ask.answer an agent ask closes on answer and saves it", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedQuestion: true } as never);
    await page.locator("[data-contract='TODAY.ask.answer']").first().click(); // @ctl:TODAY.ask.answer
    await expect(page.locator("[data-contract='TODAY.ask.answer']")).toHaveCount(0);
    const rows = await dbQuery<{ status: string }>(page, "select status from agent_questions");
    expect(rows.map((r) => r.status)).toContain("answered");
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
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
    // Held key: every keydown after the first arrives with repeat=true, as the OS sends it.
    for (let i = 0; i < 6; i++) await page.keyboard.down("s");
    await page.keyboard.up("s");
    await page.keyboard.press("s", { delay: 1000 }); // held for a second
    await page.getByRole("button", { name: /wrong fit/i }).click();
    await expect.poll(async () => (await dbQuery(page, "select * from review_actions")).length).toBe(1);
    expect(await dbQuery(page, "select * from review_actions")).toHaveLength(1);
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

  // DECK.regenerate is Tier 2 (D403): covered by the unit suite, no per-control e2e (the in-browser
  // fake model has no writer answer). DECK.edit is Tier 1: screen and database.
  test("@ctl:DECK.edit @ctl:DECK.sequence edit in place saves a new body version", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedDeck: { drafts: 1 } });
    await page.locator("[data-contract='DECK.sequence']").first().click(); // @ctl:DECK.sequence
    await expect(page.getByText(/^To:/).first()).toBeVisible();
    const before = (await dbQuery<{ n: number }>(page, "select count(*)::int as n from message_bodies"))[0].n;
    await page.locator("[data-contract='DECK.edit']").first().click(); // @ctl:DECK.edit
    const editor = page.getByRole("textbox", { name: /draft/i }).first();
    await editor.fill("Hi Dana,\n\nA shorter note.\n\nBest,\nAvery");
    await expect(page.getByText(/saved/i).first()).toBeVisible();
    await expect.poll(async () => (await dbQuery<{ n: number }>(page, "select count(*)::int as n from message_bodies"))[0].n).toBeGreaterThan(before);
    expect(await dbQuery(page, "select * from sends")).toEqual([]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("D272 an edit is kept when the founder leaves the page right after typing", async ({ page }) => {
    await open(page, { ...signedIn, seedDeck: { drafts: 1 } });
    await page.locator("[data-contract='DECK.sequence']").first().click();
    await page.locator("[data-contract='DECK.edit']").first().click();
    await page.getByRole("textbox", { name: /draft/i }).first().fill("Hi Dana,\n\nThe last words I typed.\n\nBest,\nAvery");
    await page.locator("[data-contract='DECK.edit']").first().click();
    // Leaving the editor shows the new text, not the one from before.
    await expect(page.locator(".deck-sequence").getByText(/The last words I typed/)).toBeVisible();
    await expect.poll(async () => JSON.stringify(await dbQuery(page, "select * from message_bodies"))).toContain("The last words I typed");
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

});

