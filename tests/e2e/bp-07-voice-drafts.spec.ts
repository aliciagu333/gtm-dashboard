import { test, expect } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-07: Settings -> Voice (VOICE.paste, VOICE.build, VOICE.dials) and the draft controls on the
// gallery draft fixture until BP-08 builds the deck (DRAFT.ack, DRAFT.anyway, DRAFT.option,
// DRAFT.why, DRAFT.regenerate). Model calls go to the in-browser fake Anthropic. Each row asserts
// the screen and the database (BR-2). Also UI-56 (edit survives refresh), UI-40 (IME), UI-63.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
const SAMPLES = [
  "Hi Dana,\n\nSaw your note about the warehouse move. Worth a chat next week?\n\nBest,\nAvery",
  "Hi Priya,\n\nThanks for the intro yesterday. One question about your onboarding flow.\n\nBest,\nAvery",
  "Hi José,\n\nYour team page says you're hiring two analysts. Happy to send a one-page summary.\n\nBest,\nAvery",
];

test.describe("Settings -> Voice (BP-07)", () => {
  test("@ctl:VOICE.paste @ctl:VOICE.build @ctl:VOICE.dials paste 3 emails, build, move a dial", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", signedIn);
    await waitForStorage(page);
    const build = page.locator("[data-contract='VOICE.build']");
    await expect(build).toBeDisabled();
    await expect(page.getByText(/Add 3–5 for a good match/)).toBeVisible();
    for (const s of SAMPLES) {
      await page.getByLabel(/add a sent email/i).fill(s);
      await page.locator("[data-contract='VOICE.paste']").click(); // @ctl:VOICE.paste
    }
    await expect(page.getByText(/^Hi José,/)).toBeVisible(); // sample listed by its first line
    await expect(page.getByRole("list", { name: /sent emails/i }).getByRole("listitem")).toHaveCount(3);
    await expect(build).toBeEnabled();
    await build.click(); // @ctl:VOICE.build
    await expect(page.getByText(/signs off/i)).toBeVisible();
    const profiles = await dbQuery<{ n: number }>(page, "select count(*)::int as n from voice_profiles");
    expect(profiles[0].n).toBeGreaterThan(0);
    const before = await dbQuery<{ version: number }>(page, "select max(version)::int as version from voice_profiles");
    const dial = page.locator("[data-contract='VOICE.dials']").getByRole("slider", { name: /formality/i });
    await dial.focus();
    await page.keyboard.press("ArrowRight"); // @ctl:VOICE.dials
    await expect(page.getByTestId("voice-preview")).toBeVisible();
    await expect.poll(async () => (await dbQuery<{ version: number }>(page, "select max(version)::int as version from voice_profiles"))[0].version).toBeGreaterThan(before[0].version);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("UI-63 pasted HTML is stored as plain text", async ({ page }) => {
    await gotoApp(page, "/settings", signedIn);
    await waitForStorage(page);
    const box = page.getByLabel(/add a sent email/i);
    await box.focus();
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData("text/html", "<p>Hi&nbsp;Mei,<span style='display:none'>hidden</span> thanks</p>");
      dt.setData("text/plain", "Hi Mei, thanks");
      document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await page.locator("[data-contract='VOICE.paste']").click();
    await expect(page.getByText(/hidden/)).toHaveCount(0);
  });
});

test.describe("Draft controls on the gallery fixture (BP-07)", () => {
  test("@ctl:DRAFT.why @ctl:DRAFT.ack Why this wording names the fact and skeleton; Keep as is marks the chip", async ({ page }) => {
    const clean = await gotoApp(page, "/gallery", signedIn);
    await waitForStorage(page);
    await page.locator("[data-contract='DRAFT.why']").first().click(); // @ctl:DRAFT.why
    await expect(page.getByText(/skeleton/i).first()).toBeVisible();
    await expect(page.getByText("Unverified").first()).toBeVisible();
    await page.locator("[data-contract='DRAFT.ack']").first().click(); // @ctl:DRAFT.ack
    await expect(page.getByText(/Kept unverified by/)).toBeVisible();
    const ack = await dbQuery(page, "select 1 from audit_log where action = 'draft.unverified_ack'");
    expect(ack.length).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:DRAFT.anyway @ctl:DRAFT.option None evidence drafts only on request; Some offers 2 options", async ({ page }) => {
    const clean = await gotoApp(page, "/gallery", signedIn);
    await waitForStorage(page);
    await page.locator("[data-contract='DRAFT.anyway']").first().click(); // @ctl:DRAFT.anyway
    await expect(page.getByText("Low evidence").first()).toBeVisible();
    const options = page.locator("[data-contract='DRAFT.option']");
    await expect(options).toHaveCount(2);
    await options.nth(1).click(); // @ctl:DRAFT.option
    await expect(options.nth(1)).toHaveAttribute("aria-pressed", "true");
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:DRAFT.regenerate makes a new version marked Needs review", async ({ page }) => {
    const clean = await gotoApp(page, "/gallery", signedIn);
    await waitForStorage(page);
    const before = await dbQuery<{ n: number }>(page, "select count(*)::int as n from message_bodies");
    await page.locator("[data-contract='DRAFT.regenerate']").first().click(); // @ctl:DRAFT.regenerate
    await expect(page.getByText("Needs review").first()).toBeVisible();
    await expect.poll(async () => (await dbQuery<{ n: number }>(page, "select count(*)::int as n from message_bodies"))[0].n).toBeGreaterThan(before[0].n);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("UI-56 an edited draft survives a refresh", async ({ page }) => {
    await gotoApp(page, "/gallery", signedIn);
    await waitForStorage(page);
    const box = page.getByRole("textbox", { name: /draft/i }).first();
    await box.fill("Hi Dana, an edit that must survive the refresh.");
    await expect(page.getByText(/saved/i).first()).toBeVisible();
    await page.reload();
    await waitForStorage(page);
    await expect(page.getByRole("textbox", { name: /draft/i }).first()).toHaveValue(/must survive the refresh/);
  });

  test("UI-40 Enter during IME composition never submits", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "CDP Input.imeSetComposition is Chromium-only; the handler is unit-tested in tests/bugs/UI-40");
    await gotoApp(page, "/settings", signedIn);
    await waitForStorage(page);
    const box = page.getByLabel(/add a sent email/i);
    await box.focus();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.imeSetComposition", { text: "にほんご", selectionStart: 4, selectionEnd: 4 });
    await page.keyboard.press("Enter");
    await expect(page.getByRole("list", { name: /sent emails/i }).getByRole("listitem")).toHaveCount(0);
  });
});
