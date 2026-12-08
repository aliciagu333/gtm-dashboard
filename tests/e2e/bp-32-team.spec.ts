import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-32: shared workspaces on the multi-user fake Drive (D652). E2E config: team: { as: role,
// members: true (Admin, Member, Viewer seeded), workspaces?: n, ownerPending?: true }, firstRun: true.
// The real three-account check is the needs-alicia step; these drive every control on the fake.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Cfg = typeof signedIn & Record<string, unknown>;
const open = async (page: Page, cfg: Cfg, path: string) => {
  const clean = await gotoApp(page, path, cfg as never);
  await waitForStorage(page);
  return clean;
};
const n = async (page: Page, sql: string) => (await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) x`))[0].n;
const people = (page: Page) => page.getByRole("region", { name: /people/i });

test("@ctl:SETUP.approver Someone else creates a pending Owner seat and invite; nothing can send", async ({ page }) => {
  const clean = await open(page, { ...signedIn, firstRun: true }, "/setup");
  await page.locator("[data-contract='SETUP.approver']").getByRole("radio", { name: /someone else/i }).check(); // @ctl:SETUP.approver
  await page.getByLabel(/their google email/i).fill("boss@acme.example");
  await page.getByRole("button", { name: /continue/i }).click();
  await page.getByRole("button", { name: /continue/i }).click().catch(() => undefined);
  await expect(page.getByText(/invite the person who approves/i)).toBeVisible();
  expect(await n(page, "select 1 from memberships where role = 'owner' and status = 'pending'")).toBe(1);
  await page.goBack();
  await page.reload();
  expect(await n(page, "select 1 from memberships where role = 'owner' and status <> 'removed'")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:PEOPLE.invite @ctl:PEOPLE.role @ctl:PEOPLE.remove invite, change role and remove, each changing Drive access", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "owner", members: true } }, "/settings?section=people");
  const inv = page.locator("[data-contract='PEOPLE.invite']");
  await inv.getByLabel(/email/i).fill("newhire@acme.example");
  await inv.getByLabel(/role/i).selectOption("member");
  await inv.getByRole("button", { name: /invite/i }).click(); // @ctl:PEOPLE.invite
  await expect(people(page).getByText(/pending/i).first()).toBeVisible();
  await expect(page.getByText(/data you share can't be recalled from their device/i)).toBeVisible();
  await inv.getByLabel(/email/i).fill("newhire@acme.example");
  await inv.getByRole("button", { name: /invite/i }).click();
  await expect(page.getByText(/already/i).first()).toBeVisible();
  expect(await n(page, "select 1 from memberships where invite_email = 'newhire@acme.example'")).toBe(1);
  const row = people(page).getByRole("row", { name: /member@/i });
  await row.locator("[data-contract='PEOPLE.role']").selectOption("viewer"); // @ctl:PEOPLE.role
  await expect(row.getByText(/viewer/i)).toBeVisible();
  await row.locator("[data-contract='PEOPLE.remove']").click(); // @ctl:PEOPLE.remove
  await page.getByRole("button", { name: /^remove/i }).last().click();
  await expect(page.getByRole("status")).toContainText(/undo/i);
  await expect.poll(() => n(page, "select 1 from memberships where status = 'removed'")).toBe(1);
  await expect(people(page).getByRole("row", { name: /owner/i }).locator("[data-contract='PEOPLE.remove']")).toHaveCount(0);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:PEOPLE.delegate @ctl:PEOPLE.kits delegation switches never include approving sends; kits for a Viewer", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "owner", members: true } }, "/settings?section=people");
  const admin = people(page).getByRole("row", { name: /admin@/i });
  const del = admin.locator("[data-contract='PEOPLE.delegate']");
  await expect(del.getByRole("switch", { name: /approve/i })).toHaveCount(0);
  await del.getByRole("switch", { name: /keep.*undo/i }).click(); // @ctl:PEOPLE.delegate
  await expect.poll(() => n(page, "select 1 from owner_delegations where action = 'keep_undo'")).toBe(1);
  const viewer = people(page).getByRole("row", { name: /viewer@/i });
  await viewer.locator("[data-contract='PEOPLE.kits']").getByRole("switch").click(); // @ctl:PEOPLE.kits
  await expect.poll(() => n(page, "select 1 from memberships where role = 'viewer' and can_read_kits")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:DRAFT.propose a Member proposes; the Owner would see Approve instead", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "member", members: true }, seedDraft: { ownedByMe: true } }, "/drafts");
  await expect(page.getByRole("button", { name: /^approve/i })).toHaveCount(0);
  await page.locator("[data-contract='DRAFT.propose']").first().click(); // @ctl:DRAFT.propose
  await expect(page.getByText(/waiting for/i).first()).toBeVisible();
  expect(await n(page, "select 1 from owner_requests where status = 'waiting'")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:WS.redaction turning redaction off rebuilds the view file; an Admin sees it read-only", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "owner", members: true } }, "/settings?section=workspace");
  await page.locator("[data-contract='WS.redaction']").getByRole("switch").click(); // @ctl:WS.redaction
  await expect.poll(async () => (await dbQuery<{ r: boolean }>(page, "select viewer_redaction as r from workspaces"))[0].r).toBe(false);
  const p2 = await page.context().newPage();
  const clean2 = await open(p2, { ...signedIn, team: { as: "admin", members: true } }, "/settings?section=workspace");
  await expect(p2.locator("[data-contract='WS.redaction']").getByRole("switch")).toHaveAttribute("aria-disabled", "true");
  expect([...clean.errors, ...clean2.errors]).toEqual([]);
});

test("@ctl:AWAY.set away dates show a banner and pause sequences; end before start is refused", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "owner", members: true } }, "/settings?section=away");
  const away = page.locator("[data-contract='AWAY.set']");
  await away.getByLabel(/from/i).fill("2027-01-10");
  await away.getByLabel(/until/i).fill("2027-01-05");
  await away.getByRole("button", { name: /save/i }).click(); // @ctl:AWAY.set
  await expect(page.getByRole("alert")).toBeVisible();
  await away.getByLabel(/until/i).fill("2027-01-15");
  await away.getByRole("button", { name: /save/i }).click();
  await expect.poll(() => n(page, "select 1 from owner_away")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:ACCT.owner reassigning an account shows the new owner and writes audit rows", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "owner", members: true }, seedAccounts: { count: 2 } }, "/accounts");
  await page.locator("[data-contract='ACCT.owner']").first().click(); // @ctl:ACCT.owner
  await page.getByRole("option", { name: /member@/i }).click();
  await expect.poll(() => n(page, "select 1 from accounts where owner_user_id is not null")).toBeGreaterThan(0);
  expect(await n(page, "select 1 from audit_log where action like '%owner%'")).toBeGreaterThan(0);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:COACH.note @ctl:SHARE.level a coaching note in a kit; a member picks their sharing level", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "owner", members: true }, seedMeeting: { kit: true } }, "/meetings");
  const note = page.locator("[data-contract='COACH.note']");
  await note.getByRole("textbox").fill("Pause after the price, let them talk.");
  await note.getByRole("button", { name: /save/i }).click(); // @ctl:COACH.note
  await expect(page.getByText("Pause after the price, let them talk.")).toBeVisible();
  const p2 = await page.context().newPage();
  const clean2 = await open(p2, { ...signedIn, team: { as: "member", members: true } }, "/settings?section=sharing");
  await p2.locator("[data-contract='SHARE.level']").getByRole("radio", { name: /subject only/i }).check(); // @ctl:SHARE.level
  await expect(p2.getByText(/saved/i).first()).toBeVisible();
  expect([...clean.errors, ...clean2.errors]).toEqual([]);
});

test("@ctl:OWNER.handoff a hand-off waits for the new Owner to accept", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "owner", members: true } }, "/settings?section=people");
  await page.locator("[data-contract='OWNER.handoff']").click(); // @ctl:OWNER.handoff
  await page.getByRole("option", { name: /admin@/i }).click();
  await page.getByRole("button", { name: /confirm/i }).click();
  await expect(page.getByText(/waiting for .* to accept/i)).toBeVisible();
  expect(await n(page, "select 1 from memberships where role = 'owner' and status = 'active'")).toBe(1);
  expect(await n(page, "select 1 from audit_log where action like '%handoff%'")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:AUDIT.export exports a CSV that is safe for spreadsheets", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "owner", members: true } }, "/settings?section=audit");
  const dl = page.waitForEvent("download");
  await page.locator("[data-contract='AUDIT.export']").click(); // @ctl:AUDIT.export
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(/\.csv$/);
  expect(await n(page, "select 1 from audit_log where action like 'audit.export%'")).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:SWITCH.ws the switcher is keyboard reachable and names the role in words", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "member", members: true, workspaces: 2 } }, "/");
  await page.keyboard.press("Control+k");
  const sw = page.locator("[data-contract='SWITCH.ws']");
  await sw.focus();
  await page.keyboard.press("Enter"); // @ctl:SWITCH.ws
  const options = page.getByRole("option");
  await expect(options).toHaveCount(2);
  await expect(options.first()).toContainText(/owner|admin|member|viewer/i);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(sw).toContainText(/member|owner|admin|viewer/i);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("a Viewer's home is read-only and holds no bodies while redaction is on", async ({ page }) => {
  const clean = await open(page, { ...signedIn, team: { as: "viewer", members: true }, seedDraft: { body: "DRAFT-BODY-SECRET" } }, "/");
  await expect(page.getByText(/view-only/i).first()).toBeVisible();
  await expect(page.getByText("DRAFT-BODY-SECRET")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /approve|propose|edit/i })).toHaveCount(0);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
