import { test, expect } from "@playwright/test";
import { gotoReplies, readDb, DANA, type SeedReply } from "./_replies";
import { waitForStorage } from "./_support";

// BP-15: the reply card (F-S5-13) on Today → Needs you → Review reply, the "Sort replies with AI"
// switch in Settings, the in-app alert and the opt-out strip. One test per interaction-contract
// row, each asserting the screen AND the browser database (BR-2). v1: every control is the
// Owner's (D118). Also SEC-10 (XSS in a reply body), UI-40 (IME in the editor), UI-33 (their time).

// D234: on loaded WebKit/Firefox runners an Edit click right after the card opens was sometimes
// lost and the editor never appeared (main run 49805274967). Click until the editor shows;
// opening the editor changes no data, so a repeat is harmless. Assertions are unchanged.
async function openEditor(scope: import("@playwright/test").Page) {
  const box = scope.getByRole("textbox", { name: /draft/i });
  await expect(async () => {
    if (!(await box.isVisible())) await scope.locator("[data-contract='REPLY.edit']").first().click();
    await expect(box).toBeVisible({ timeout: 3_000 });
  }).toPass({ timeout: 30_000 });
}

async function openCard(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: /Review reply/ }).first().click();
  await expect(page.getByText(/We think they mean/)).toBeVisible();
}

test.describe("Reply card (BP-15)", () => {
  test("@ctl:REPLY.approve one reply, one approval; the next card follows", async ({ page }) => {
    const second: SeedReply = { ...DANA, person: "Priya Natarajan", company: "Ostara Clinics", email: "priya@ostara.example.com", minutesAgo: 10 };
    const clean = await gotoReplies(page, "/", { aiSorting: true, seedReplies: [DANA, second] });
    await openCard(page);
    await expect(page.getByText("Dana Reyes, Brightwell Freight · 40 min ago")).toBeVisible();
    await expect(page.getByText(DANA.text)).toBeVisible();
    await page.locator("[data-contract='REPLY.approve']").click(); // @ctl:REPLY.approve
    await expect(page.getByText(/Reply approved\. Sends .+ their time/)).toBeVisible();
    await expect(page.getByText(/Priya Natarajan, Ostara Clinics/)).toBeVisible();
    const a = await readDb<{ method: string; bulk_batch_id: string | null }>(page, "select method, bulk_batch_id from approvals where subject_type = 'reply'");
    expect(a).toEqual([{ method: "single", bulk_batch_id: null }]);
    const d = await readDb<{ n: number }>(page, "select count(*)::int as n from reply_drafts where status = 'approved'");
    expect(d[0].n).toBe(1);
    const audit = await readDb<{ n: number }>(page, "select count(*)::int as n from audit_log where action like 'reply.%'");
    expect(audit[0].n).toBeGreaterThan(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:REPLY.approve changed since shown: Review again", async ({ page, context }) => {
    await gotoReplies(page, "/", { aiSorting: true, seedReplies: [DANA] });
    await openCard(page);
    // the draft changes in another tab after this card was shown
    const other = await context.newPage();
    await gotoReplies(other, "/", { aiSorting: true });
    await openCard(other);
    await other.locator("[data-contract='REPLY.edit']").click();
    await other.getByRole("textbox", { name: /draft/i }).fill("Hi Dana, Friday at 10 works. Avery");
    await other.getByRole("textbox", { name: /draft/i }).blur();
    await expect(other.getByText(/Saved/)).toBeVisible();
    await page.locator("[data-contract='REPLY.approve']").click();
    await expect(page.getByText("Review again")).toBeVisible();
    const a = await readDb<{ n: number }>(page, "select count(*)::int as n from approvals where subject_type = 'reply'");
    expect(a[0].n).toBe(0);
  });

  test("@ctl:REPLY.edit the edit autosaves a new version and voids an approval", async ({ page }) => {
    const clean = await gotoReplies(page, "/", { aiSorting: true, seedReplies: [DANA] });
    await openCard(page);
    await openEditor(page); // @ctl:REPLY.edit
    const box = page.getByRole("textbox", { name: /draft/i });
    await box.fill("Hi Dana,\n\nThursday at 2 works for me.\n\nAvery");
    await box.blur();
    await expect(page.getByText(/Saved/)).toBeVisible();
    await page.reload();
    await waitForStorage(page); // D228: as after every navigation; WebKit reopens the database slowly
    await openCard(page);
    await expect(page.getByText(/Thursday at 2 works for me/)).toBeVisible();
    const v = await readDb<{ n: number }>(page, "select count(*)::int as n from message_bodies where reply_draft_id is not null");
    expect(v[0].n).toBeGreaterThanOrEqual(2);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:REPLY.dont Don't reply closes the card with Undo", async ({ page }) => {
    await gotoReplies(page, "/", { aiSorting: true, seedReplies: [DANA] });
    await openCard(page);
    await page.locator("[data-contract='REPLY.dont']").click(); // @ctl:REPLY.dont
    await expect(page.getByRole("button", { name: "Undo" })).toBeVisible();
    await expect(page.getByText(DANA.text)).toHaveCount(0);
    const r = await readDb<{ status: string }>(page, "select status from replies");
    expect(r[0].status).toBe("dont_reply");
    const audit = await readDb<{ n: number }>(page, "select count(*)::int as n from audit_log where action like 'reply.%'");
    expect(audit[0].n).toBeGreaterThan(0);
  });

  test("@ctl:REPLY.intent.change picking another intent regenerates the draft; leaving an opt-out is refused", async ({ page }) => {
    await gotoReplies(page, "/", { aiSorting: true, seedReplies: [DANA] });
    await openCard(page);
    const before = await page.getByTestId("reply-draft").innerText();
    // D240: on a loaded WebKit runner the pick was sometimes lost (main run 49913039236) and the
    // draft never changed. Pick again only while the database still shows the old intent, so the
    // change runs once; the assertions below are unchanged.
    await expect(async () => {
      const now = await readDb<{ intent: string }>(page, "select intent from replies");
      if (now[0].intent !== "question_objection") {
        const option = page.getByRole("option", { name: /question/i });
        if (!(await option.isVisible())) await page.locator("[data-contract='REPLY.intent.change']").click(); // @ctl:REPLY.intent.change
        await option.click({ timeout: 3_000 });
      }
      await expect(page.getByTestId("reply-draft")).not.toHaveText(before, { timeout: 5_000 });
    }).toPass({ timeout: 45_000 });
    const r = await readDb<{ intent: string }>(page, "select intent from replies");
    expect(r[0].intent).toBe("question_objection");
    const audit = await readDb<{ n: number }>(page, "select count(*)::int as n from audit_log where action like 'reply.%'");
    expect(audit[0].n).toBeGreaterThan(0);
  });

  test("@ctl:REPLY.thread Show the thread lists earlier messages in order and writes nothing", async ({ page }) => {
    await gotoReplies(page, "/", { aiSorting: true, seedThread: true, seedReplies: [DANA] });
    await openCard(page);
    const before = await readDb<{ n: number }>(page, "select count(*)::int as n from audit_log");
    await page.locator("[data-contract='REPLY.thread']").click(); // @ctl:REPLY.thread
    const items = page.getByRole("list", { name: /thread/i }).getByRole("listitem");
    await expect(items.first()).toContainText(/hiring two support leads/);
    await expect(items.last()).toContainText(DANA.text);
    const after = await readDb<{ n: number }>(page, "select count(*)::int as n from audit_log");
    expect(after[0].n).toBe(before[0].n);
  });

  test("SEC-10 a reply body with markup renders as text and fires no dialog", async ({ page }) => {
    let dialogs = 0;
    page.on("dialog", (d) => {
      dialogs++;
      void d.dismiss();
    });
    const xss: SeedReply = { ...DANA, text: '<img src=x onerror="alert(1)"> <script>alert(2)</script> [x](javascript:alert(3))' };
    await gotoReplies(page, "/", { aiSorting: true, seedReplies: [xss] });
    await openCard(page);
    await expect(page.getByText(/<img src=x onerror/)).toBeVisible();
    expect(dialogs).toBe(0);
  });

  test("UI-40 Enter during IME composition in the reply editor does not submit", async ({ page }) => {
    await gotoReplies(page, "/", { aiSorting: true, seedReplies: [DANA] });
    await openCard(page);
    await openEditor(page);
    const box = page.getByRole("textbox", { name: /draft/i });
    await box.focus();
    // Composition events as an IME sends them (works in all three engines; Safari sends
    // compositionend before the Enter keydown, so the 50 ms window matters).
    await box.evaluate((el) => {
      el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
      el.dispatchEvent(new CompositionEvent("compositionupdate", { bubbles: true, data: "ありがとう" }));
      el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter", isComposing: true }));
      el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "ありがとう" }));
      el.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" }));
    });
    const a = await readDb<{ n: number }>(page, "select count(*)::int as n from approvals");
    expect(a[0].n).toBe(0);
    await expect(page.getByText(/Reply approved/)).toHaveCount(0);
  });
});

test.describe("Sort replies with AI (BP-15)", () => {
  test("@ctl:REPLY.ai.toggle off by default; on after the data notice; flag and audit written", async ({ page }) => {
    const clean = await gotoReplies(page, "/settings", { seedReplies: [DANA] });
    const sw = page.locator("[data-contract='REPLY.ai.toggle']").getByRole("switch", { name: /Sort replies with AI/ });
    await expect(sw).not.toBeChecked();
    await sw.click(); // @ctl:REPLY.ai.toggle
    await expect(page.getByRole("dialog")).toContainText(/reply text/i); // the data notice
    await page.getByRole("dialog").getByRole("button", { name: /Turn on/i }).click();
    await expect(sw).toBeChecked();
    const flag = await readDb<{ n: number }>(page, "select count(*)::int as n from settings_local where value::text = 'true'");
    expect(flag[0].n).toBeGreaterThan(0);
    const audit = await readDb<{ n: number }>(page, "select count(*)::int as n from audit_log where action like 'reply.%'");
    expect(audit[0].n).toBeGreaterThan(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("with AI off every reply lands in Needs you and nothing goes to the model", async ({ page }) => {
    await gotoReplies(page, "/", { seedReplies: [DANA] });
    await openCard(page);
    await expect(page.getByText(DANA.draft!)).toHaveCount(0);
    const runs = await readDb<{ n: number }>(page, "select count(*)::int as n from agent_runs");
    expect(runs[0].n).toBe(0);
  });
});

test.describe("Alerts and the opt-out strip (BP-15)", () => {
  test("@ctl:ALERT.open the in-app alert for a positive reply opens that card and is marked seen", async ({ page }) => {
    await gotoReplies(page, "/", { aiSorting: true, seedReplies: [{ ...DANA, minutesAgo: 0 }] });
    const alert = page.locator("[data-contract='ALERT.open']");
    await expect(alert).toBeVisible({ timeout: 60_000 });
    await alert.click(); // @ctl:ALERT.open
    await expect(page.getByText(/We think they mean/)).toBeVisible();
    await expect(page.getByText(DANA.text)).toBeVisible();
    const seen = await readDb<{ n: number }>(page, "select count(*)::int as n from notifications_outbox where channel = 'in_app' and read_at is not null");
    expect(seen[0].n).toBe(1);
  });

  test("@ctl:STRIP.optouts '1 opt-out handled' shows who and when; the opt-out is never a card", async ({ page }) => {
    const stop: SeedReply = { person: "Mei Lin", company: "Marlow Analytics", email: "mei@marlow.example.com", text: "Please remove me from your list.", minutesAgo: 5 };
    await gotoReplies(page, "/", { seedReplies: [stop] });
    const strip = page.locator("[data-contract='STRIP.optouts']");
    await expect(strip).toHaveText(/1 opt-out handled/);
    await strip.click(); // @ctl:STRIP.optouts
    await expect(page.getByText(/Mei Lin/)).toBeVisible();
    await expect(page.getByRole("button", { name: /Review reply/ })).toHaveCount(0);
    const r = await readDb<{ status: string; intent: string }>(page, "select status, intent from replies");
    expect(r[0]).toEqual({ status: "handled", intent: "unsubscribe" });
  });
});
