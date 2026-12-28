import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, waitForToday, dbQuery } from "./_support";

// BP-09: Owner approval on the deck, Undo, the unusual-item pause, Approve all, and the stage
// switch question. Every row asserts the screen and the database (BR-2). Nothing here sends: the
// sends table stays empty. The e2e config asks the in-browser fakes to seed:
//   seedDeck: { drafts, unusual }     ready sequences awaiting the Owner (unusual = CEO first touch)
//   seedBulk: { eligible, complianceUnknown, regulated }   accounts that pass the bulk bar
//   seedApproved: { accounts, stageSwitchTo }   approved accounts, then a stage switch

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Cfg = typeof signedIn & Record<string, unknown>;
const open = async (page: Page, cfg: Cfg, path = "/") => {
  const clean = await gotoApp(page, path, cfg as never);
  // D240: on Today, wait for the deck so late panels can't move a control mid-click (D232).
  if (path === "/") await waitForToday(page);
  else await waitForStorage(page);
  return clean;
};
const deck = (page: Page) => page.getByRole("region", { name: /review accounts/i });
const cards = (page: Page) => deck(page).locator("[data-item-id]");
const noSends = async (page: Page) => expect(await dbQuery(page, "select * from sends")).toEqual([]);

test.describe("Approve on the deck (BP-09)", () => {
  test("@ctl:DECK.approve A approves the focused card: toast, counter, next card, one approval row (UI-01, UI-44)", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedDeck: { drafts: 3 } });
    await deck(page).focus();
    const first = await cards(page).first().getAttribute("data-item-id");
    await page.keyboard.press("a"); // @ctl:DECK.approve
    await expect(page.getByRole("status")).toContainText(/Approved\. First email [A-Z][a-z]+day \d{1,2}:\d{2} (am|pm) their time to .+\. Undo/);
    await expect(page.getByText("2 of 3 · 1 approved")).toBeVisible();
    await expect(cards(page).first()).not.toHaveAttribute("data-item-id", first!);
    const rows = await dbQuery<{ method: string }>(page, "select method from approvals");
    expect(rows).toEqual([{ method: "single" }]);
    expect((await dbQuery<{ status: string }>(page, "select distinct status from sequence_steps where status = 'approved'")).length).toBe(1);
    await noSends(page);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:DECK.undo Undo in the toast returns the card to Needs review", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedDeck: { drafts: 2 } });
    await page.locator("[data-contract='DECK.approve']").first().click();
    await page.getByRole("status").getByRole("button", { name: "Undo" }).click(); // @ctl:DECK.undo
    await expect(page.getByText("Needs review").first()).toBeVisible();
    const live = await dbQuery(page, "select * from approvals where undone_at is null");
    expect(live).toEqual([]);
    expect(await dbQuery(page, "select * from sequence_steps where status <> 'ready'")).toEqual([]);
    await noSends(page);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  // D278: a card's details arrived after its buttons and pushed them down 21 px, so a click in that
  // moment missed. Every card, also the ones behind, and also "Open the evidence".
  test("a card's buttons never move or vanish once they show, on every card and after Next", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __seen: Record<string, (number | null)[]> };
      w.__seen = {};
      const look = () => {
        for (const card of document.querySelectorAll("[data-item-id]")) {
          for (const contract of ["DECK.edit", "DECK.evidence.open"]) {
            const key = `${contract} ${card.getAttribute("data-item-id")}`;
            const b = card.querySelector(`[data-contract='${contract}']`);
            const at = b ? Math.round(b.getBoundingClientRect().top - card.getBoundingClientRect().top) : null;
            if (at === null && !w.__seen[key]) continue; // not shown yet
            const list = (w.__seen[key] ??= []);
            if (list.at(-1) !== at) list.push(at);
          }
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    await open(page, { ...signedIn, seedDeck: { drafts: 3, unusual: 1 } });
    await expect(cards(page).first().getByText("you send")).toBeVisible();
    await deck(page).focus();
    await page.keyboard.press("j");
    await expect(cards(page).nth(1)).toHaveAttribute("aria-current", "true");
    await expect(cards(page).getByText("you send")).toHaveCount(await cards(page).count()); // every card's details are in
    await expect(cards(page).locator("[data-contract='DECK.edit']")).toHaveCount(await cards(page).count());
    const seen = await page.evaluate(() => (window as unknown as { __seen: Record<string, (number | null)[]> }).__seen);
    expect(Object.keys(seen).some((k) => k.startsWith("DECK.evidence.open"))).toBe(true);
    for (const [button, places] of Object.entries(seen)) expect(places, button).toHaveLength(1);
  });

  test("@ctl:DECK.evidence.open an unusual card cannot be approved until its evidence is opened", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedDeck: { drafts: 1, unusual: 1 } });
    const approve = page.locator("[data-contract='DECK.approve']").first();
    await expect(page.getByText("Check this one").first()).toBeVisible();
    await expect(approve).toHaveAttribute("aria-disabled", "true");
    await expect(approve).toHaveAttribute("aria-describedby", /.+/);
    await approve.click({ force: true });
    expect(await dbQuery(page, "select * from approvals")).toEqual([]);
    await page.locator("[data-contract='DECK.evidence.open']").first().click(); // @ctl:DECK.evidence.open
    await expect(approve).not.toHaveAttribute("aria-disabled", "true");
    const ra = await dbQuery<{ opened_evidence: boolean }>(page, "select opened_evidence from review_actions where opened_evidence");
    expect(ra.length).toBeGreaterThanOrEqual(1);
    await approve.click();
    await expect.poll(async () => (await dbQuery(page, "select * from approvals")).length).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("GC-A1 a script-dispatched click or A key approves nothing (D415)", async ({ page }) => {
    await open(page, { ...signedIn, seedDeck: { drafts: 2 } });
    await expect(page.locator("[data-contract='DECK.approve']").first()).toBeEnabled();
    await page.evaluate(() => {
      (document.querySelector("[data-contract='DECK.approve']") as HTMLButtonElement).click();
      const region = document.querySelector("[data-item-id]")?.closest("section, [role='region']") ?? document.body;
      region.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    });
    await expect(cards(page)).toHaveCount(2);
    expect(await dbQuery(page, "select * from approvals")).toEqual([]);
  });

  test("UI-16 / CC-31 a failed approve shows the reason and leaves the card in the deck", async ({ page }) => {
    await open(page, { ...signedIn, seedDeck: { drafts: 1 }, approveFails: "stale_version" });
    await page.locator("[data-contract='DECK.approve']").first().click();
    await expect(page.getByText("This changed. Review again")).toBeVisible();
    await expect(cards(page)).toHaveCount(1);
    expect(await dbQuery(page, "select * from approvals")).toEqual([]);
  });

  test("UI-52 two tabs: approve in one, the other shows approved and a second A changes nothing", async ({ context }) => {
    const a = await context.newPage();
    const b = await context.newPage();
    await open(a, { ...signedIn, seedDeck: { drafts: 2 } });
    await open(b, signedIn);
    const id = await cards(b).first().getAttribute("data-item-id");
    await deck(a).focus();
    await a.keyboard.press("a");
    // D248: 10 s, not 2 s: a loaded WebKit CI runner took longer than 2 s for the other tab's change
    // notice and refresh (main ad3f1e1, 648bf80); the tab still has to clear the card by itself.
    await expect(b.locator(`[data-item-id='${id}']`)).toHaveCount(0, { timeout: 10_000 });
    expect((await dbQuery(b, "select * from approvals")).length).toBe(1);
  });
});

test.describe("Approve all (BP-09)", () => {
  test("@ctl:BULK.open @ctl:BULK.confirm summary first, focus on its heading, then N approved, M held back", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedBulk: { eligible: 4, complianceUnknown: 1, regulated: true } }, "/accounts");
    await page.locator("[data-contract='BULK.open']").click(); // @ctl:BULK.open
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading").first()).toBeFocused();
    expect(await dbQuery(page, "select * from approvals")).toEqual([]);
    expect((await dbQuery<{ status: string }>(page, "select status from bulk_batches")).map((r) => r.status)).toEqual(["draft"]);
    await expect(dialog.getByText("Compliance not verified")).toBeVisible();
    await expect(dialog.getByText(/LinkedIn/)).toBeVisible();
    const confirm = dialog.locator("[data-contract='BULK.confirm']");
    await expect(confirm).toHaveText("Approve 4");
    await confirm.click(); // @ctl:BULK.confirm
    await expect(page.getByRole("status")).toContainText("4 approved, 1 held back");
    await expect(page.locator("[data-contract='BULK.open']")).toBeFocused();
    const rows = await dbQuery<{ method: string }>(page, "select method from approvals");
    expect(rows).toHaveLength(4);
    expect(rows.every((r) => r.method === "bulk")).toBe(true);
    await noSends(page);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:BULK.cancel Cancel and Esc approve nothing and return focus to Approve all", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedBulk: { eligible: 3 } }, "/accounts");
    const openBtn = page.locator("[data-contract='BULK.open']");
    await openBtn.click();
    await page.getByRole("dialog").locator("[data-contract='BULK.cancel']").click(); // @ctl:BULK.cancel
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(openBtn).toBeFocused();
    await openBtn.click();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(openBtn).toBeFocused();
    expect(await dbQuery(page, "select * from approvals")).toEqual([]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("Approve all is hidden with fewer than 2 eligible accounts", async ({ page }) => {
    await open(page, { ...signedIn, seedBulk: { eligible: 1 } }, "/accounts");
    await expect(page.locator("[data-contract='BULK.open']")).toHaveCount(0);
  });
});

test.describe("Stage switch (BP-09)", () => {
  test("@ctl:STAGE.keep_redraft each approved account gets one Keep or redraft question; Keep changes nothing", async ({ page }) => {
    const clean = await open(page, { ...signedIn, seedApproved: { accounts: 3, stageSwitchTo: "series_a_plus" } });
    const asks = page.locator("[data-contract='STAGE.keep_redraft']");
    await expect(page.getByText(/Keep or redraft for Series A\+\?/).first()).toBeVisible();
    expect((await dbQuery(page, "select * from agent_questions where status = 'open'")).length).toBe(3);
    const before = await dbQuery<{ content_hash: string }>(page, "select content_hash from approvals where undone_at is null order by content_hash");
    await asks.getByRole("button", { name: "Keep" }).first().click(); // @ctl:STAGE.keep_redraft
    await expect.poll(async () => (await dbQuery(page, "select * from agent_questions where status = 'open'")).length).toBe(2);
    expect(await dbQuery(page, "select content_hash from approvals where undone_at is null order by content_hash")).toEqual(before);
    await noSends(page);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
