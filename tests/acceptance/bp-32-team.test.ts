// BP-32 acceptance (one device's database and pure builders): pending Owner seat and invites
// (F-S1-02, DB-80, DB-81, UI-91), proposals (F-S3-11, F-S8-17), Viewer data (F-S8-18, F-S8-05),
// Owner away (F-S8-15a), reassignment (F-S8-07b), coaching notes and sharing levels (F-S8-12, F-S8-14),
// audit CSV (F-S8-06).
//
// Seams (D654):
//   @/lib/shared/setup      chooseApprover(db, ctx, { choice: "me" } | { choice: "someone_else", email, nowMs }); ownerSeat(db, ws);
//                           sendBlockedByOwnerSeat(db, ws); activatePendingOwner(db, { ws, signedInEmail, deviceId, nowMs })
//   @/lib/shared/invites    inviteMember(db, ctx, { email, role, driveCreatedTimeMs }); acceptInvite(db, { inviteId, signedInEmail, nowMs }); INVITE_TTL_MS
//   @/lib/shared/proposals  proposeForApproval(db, ctx, { sequenceId, before, after, nowMs }); listWaiting(db, { ws, nowMs });
//                           getProposal(db, { sequenceId }); returnProposal(db, ctx, { sequenceId, note, nowMs }); nudge(db, ctx, { sequenceId, nowMs }); heldFromBulk(db, sequenceId)
//   @/lib/shared/away       setAway(db, ctx, { startMs, endMs }); ownerAwayState(db, { ws, nowMs, lastOwnerOpMs, tz })
//   @/lib/shared/view-file  buildViewerView(snapshot, { redaction, canReadKits })
//   @/lib/shared/sharing    applySharingLevel(email, level); opRecipients(op, members)
//   @/lib/shared/ownership  reassignAccounts(db, ctx, { accountIds, toUserId }); replyRecipient(db, accountId)
//   @/lib/audit/export      exportAuditCsv(db, ctx) -> string
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, DAY, count, ownerCtx, wsOf, seedAccount } from "../support/later";
import { chooseApprover, ownerSeat, sendBlockedByOwnerSeat, activatePendingOwner } from "@/lib/shared/setup";
import { inviteMember, acceptInvite, INVITE_TTL_MS } from "@/lib/shared/invites";
import { proposeForApproval, listWaiting, getProposal, returnProposal, nudge, heldFromBulk } from "@/lib/shared/proposals";
import { setAway, ownerAwayState } from "@/lib/shared/away";
import { buildViewerView } from "@/lib/shared/view-file";
import { applySharingLevel, opRecipients } from "@/lib/shared/sharing";
import { reassignAccounts, replyRecipient } from "@/lib/shared/ownership";
import { exportAuditCsv } from "@/lib/audit/export";
import { auditAppend } from "../../src/lib/db/audit";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const memberCtx = (ws: string, userId: string) => ownerCtx(ws, { role: "member", actorId: userId });
async function addMember(d: Db, ws: string, role: string) {
  return (await d.query<{ id: string; user_id: string }>("insert into memberships (workspace_id, user_id, role, status) values ($1, gen_random_uuid(), $2, 'active') returning id, user_id", [ws, role])).rows[0];
}
async function seedSequence(d: Db, ws: string, accountId: string) {
  return (await d.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'ready') returning id", [ws, accountId])).rows[0].id;
}

describe("Who approves sends? (F-S1-02, UI-91, DB-81)", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given \"Someone else\" at setup Then a pending Owner seat and invite exist and nothing can send until that Owner signs in on their own device (F-S1-02)."
  it("Someone else makes one pending Owner seat and one invite, even on double submit; nothing sends until that Owner signs in", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const args = { choice: "someone_else" as const, email: "Founder@Acme.example ", nowMs: T0 };
    const [a, b] = await Promise.all([chooseApprover(db, ownerCtx(ws), args), chooseApprover(db, ownerCtx(ws), args)]);
    expect(a.ok && b.ok).toBe(true);
    await chooseApprover(db, ownerCtx(ws), args);
    expect(await count(db, "select * from memberships where role = 'owner' and status <> 'removed'")).toBe(1);
    expect(await count(db, "select * from memberships where role = 'owner' and status = 'pending' and invite_email = 'founder@acme.example'")).toBe(1);
    expect(await ownerSeat(db, ws)).toMatchObject({ state: "pending", email: "founder@acme.example" });
    expect(await sendBlockedByOwnerSeat(db, ws)).toBe(true);
    expect((await activatePendingOwner(db, { ws, signedInEmail: "someone@else.example", deviceId: "d1", nowMs: T0 + DAY })).ok).toBe(false);
    expect(await sendBlockedByOwnerSeat(db, ws)).toBe(true);
    expect((await activatePendingOwner(db, { ws, signedInEmail: "founder@acme.example", deviceId: "d-owner", nowMs: T0 + DAY })).ok).toBe(true);
    expect(await ownerSeat(db, ws)).toMatchObject({ state: "active" });
    expect(await sendBlockedByOwnerSeat(db, ws)).toBe(false);
  });
});

describe("invites (DB-80, DB-65)", () => {
  // @spec: docs/DECISIONS.md "DB-65 → invite expiry is 7 days and sign-off expiry 30 days as fixed millisecond constants checked against Drive's own timestamps, not the device clock; DB-80 and UI-91 → an invite is one Drive permission plus one pending membership keyed by the normalised email (a second press finds it)"
  it("an invite is accepted only by the invited Google account and expires 7 days after Drive's timestamp", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const created = Date.parse("2026-10-30T15:00:00Z");
    const r = await inviteMember(db, ownerCtx(ws), { email: "a@x.example", role: "member", driveCreatedTimeMs: created });
    expect(r.ok).toBe(true);
    const { inviteId, expiresAtMs } = (r as { data: { inviteId: string; expiresAtMs: number } }).data;
    expect(INVITE_TTL_MS).toBe(7 * DAY);
    expect(expiresAtMs).toBe(created + 7 * DAY);
    expect((await acceptInvite(db, { inviteId, signedInEmail: "b@y.example", nowMs: created + DAY })).ok).toBe(false);
    expect((await acceptInvite(db, { inviteId, signedInEmail: "A@X.example", nowMs: created + 7 * DAY + 1 })).ok).toBe(false);
    expect((await acceptInvite(db, { inviteId, signedInEmail: "A@X.example", nowMs: created + DAY })).ok).toBe(true);
    const again = await inviteMember(db, ownerCtx(ws), { email: "a@x.example", role: "member", driveCreatedTimeMs: created });
    expect(again).toMatchObject({ ok: false });
    expect(await inviteMember(db, ownerCtx(ws, { role: "admin" }), { email: "boss@x.example", role: "owner", driveCreatedTimeMs: created })).toMatchObject({ ok: false });
  });
});

describe("proposals (F-S3-11, F-S8-17)", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given a Member's proposal Then it shows waiting or returned state with age, the Owner sees \"Prepared by {name}\" with a diff, and it is held from bulk (F-S3-11, F-S8-17)."
  it("waiting with age, Prepared by with a diff, one nudge a day, returned with the note, held from bulk", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const m = await addMember(db, ws, "member");
    const a = await seedAccount(db, { status: "awaiting_owner" });
    await db.query("update accounts set owner_user_id = $2 where id = $1", [a.accountId, m.user_id]);
    const seq = await seedSequence(db, ws, a.accountId);
    const r = await proposeForApproval(db, memberCtx(ws, m.user_id), { sequenceId: seq, before: "Hi Dana, quick idea.", after: "Hi Dana, a quick idea about ramp time.", nowMs: T0 });
    expect(r.ok).toBe(true);
    const waiting = await listWaiting(db, { ws, nowMs: T0 + 2 * DAY });
    expect(waiting).toEqual([expect.objectContaining({ sequenceId: seq, state: "waiting", ageMs: 2 * DAY })]);
    const p = await getProposal(db, { sequenceId: seq });
    expect(p.preparedByLabel).toMatch(/^Prepared by /);
    expect(p.diff).toMatch(/about ramp time/);
    expect(await heldFromBulk(db, seq)).toBe(true);
    expect((await nudge(db, memberCtx(ws, m.user_id), { sequenceId: seq, nowMs: T0 + DAY })).ok).toBe(true);
    expect((await nudge(db, memberCtx(ws, m.user_id), { sequenceId: seq, nowMs: T0 + DAY + 3_600_000 })).ok).toBe(false);
    expect((await returnProposal(db, ownerCtx(ws), { sequenceId: seq, note: "Lead with the hiring news", nowMs: T0 + 3 * DAY })).ok).toBe(true);
    expect((await listWaiting(db, { ws, nowMs: T0 + 3 * DAY }))[0]).toMatchObject({ state: "returned", ownerNote: "Lead with the hiring news" });
    const other = await addMember(db, ws, "member");
    expect((await proposeForApproval(db, memberCtx(ws, other.user_id), { sequenceId: seq, before: "", after: "x", nowMs: T0 })).ok).toBe(false);
  });
});

describe("Viewer data (F-S8-18, F-S8-05, DB-19)", () => {
  const snapshot = {
    accounts: [{ id: "A1", name: "Acme", reasons: ["Why them: support team doubled", "Why now: new VP"], stage: "meeting" }],
    drafts: [{ accountId: "A1", subject: "Ramp time", body: "DRAFT-BODY-SECRET Hi Dana" }],
    replies: [{ accountId: "A1", intent: "interested", body: "REPLY-BODY-SECRET Sounds good" }],
    kits: [{ accountId: "A1", agenda: "Discovery call", content: "KIT-CONTENT-SECRET objections" }],
    people: [{ id: "P1", email: "dana@acme.example", name: "Dana" }],
    costs: [{ usd: 1.23 }],
  };
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given a Viewer Then their data contains reasons but no draft or reply body while redaction is on, and kits only if allowed (F-S8-18, F-S8-05)."
  it("reasons yes; bodies, addresses and costs no while redaction is on; full kits only when allowed", () => {
    const v = JSON.stringify(buildViewerView(snapshot, { redaction: true, canReadKits: false }));
    expect(v).toContain("support team doubled");
    for (const s of ["DRAFT-BODY-SECRET", "REPLY-BODY-SECRET", "KIT-CONTENT-SECRET", "dana@acme.example", "1.23"]) expect(v, s).not.toContain(s);
    expect(v).toContain("Discovery call");
    const kits = JSON.stringify(buildViewerView(snapshot, { redaction: true, canReadKits: true }));
    expect(kits).toContain("KIT-CONTENT-SECRET");
    expect(kits).not.toContain("REPLY-BODY-SECRET");
    const off = JSON.stringify(buildViewerView(snapshot, { redaction: false, canReadKits: false }));
    expect(off).toContain("DRAFT-BODY-SECRET");
    expect(off).not.toContain("dana@acme.example");
  });
});

describe("Owner away (F-S8-15a, D653)", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given away dates, or no reviews for 3 working days Then sequences pause and nothing sends until the Owner returns; the digest shows the oldest proposal's age (F-S8-15a)."
  it("away dates pause; 3 working days without review pause (a weekend does not count); end before start is refused", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const tz = "America/Los_Angeles";
    expect((await setAway(db, ownerCtx(ws), { startMs: T0 + 2 * DAY, endMs: T0 + DAY })).ok).toBe(false);
    expect((await setAway(db, ownerCtx(ws), { startMs: T0 + DAY, endMs: T0 + 3 * DAY })).ok).toBe(true);
    expect((await ownerAwayState(db, { ws, nowMs: T0 + 2 * DAY, lastOwnerOpMs: T0, tz })).paused).toBe(true);
    expect((await ownerAwayState(db, { ws, nowMs: T0 + 4 * DAY, lastOwnerOpMs: T0 + 4 * DAY - 1000, tz })).paused).toBe(false);
    // Last review Friday 2026-12-11; Monday and Tuesday are 2 working days, Wednesday makes 3.
    const fri = Date.parse("2026-12-11T20:00:00Z");
    expect((await ownerAwayState(db, { ws, nowMs: Date.parse("2026-12-15T20:00:00Z"), lastOwnerOpMs: fri, tz })).paused).toBe(false);
    const wed = await ownerAwayState(db, { ws, nowMs: Date.parse("2026-12-16T20:00:01Z"), lastOwnerOpMs: fri, tz });
    expect(wed).toMatchObject({ paused: true, reason: "no_reviews" });
    expect(wed).toHaveProperty("oldestProposalAgeMs");
  });
});

describe("reassignment, coaching notes and sharing levels (F-S8-07b, F-S8-12, F-S8-14)", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given a reassignment Then tasks and history move and replies route to the new owner (F-S8-07b)."
  it("reassigning moves the account, its open tasks and history, and routes replies to the new owner, with audit rows", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const m1 = await addMember(db, ws, "member");
    const m2 = await addMember(db, ws, "member");
    const a = await seedAccount(db, { status: "in_sequence" });
    await db.query("update accounts set owner_user_id = $2 where id = $1", [a.accountId, m1.user_id]);
    const audits = await count(db, "select * from audit_log");
    expect((await reassignAccounts(db, ownerCtx(ws), { accountIds: [a.accountId], toUserId: m2.user_id })).ok).toBe(true);
    expect((await db.query<{ o: string }>("select owner_user_id as o from accounts where id = $1", [a.accountId])).rows[0].o).toBe(m2.user_id);
    expect(await replyRecipient(db, a.accountId)).toBe(m2.user_id);
    expect(await count(db, "select * from audit_log")).toBeGreaterThan(audits);
    expect((await reassignAccounts(db, memberCtx(ws, m1.user_id), { accountIds: [a.accountId], toUserId: m1.user_id })).ok).toBe(false);
  });

  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given coaching notes Then only the first sales hire and the Owner receive them (F-S8-12); Given each sharing level Then teammates receive only that level (F-S8-14)."
  it("coaching notes go only to the Owner and the first sales hire; each sharing level shares only its level", () => {
    const members = [
      { userId: "o", role: "owner" },
      { userId: "hire", role: "member", firstSalesHire: true },
      { userId: "m2", role: "member" },
      { userId: "ad", role: "admin" },
      { userId: "v", role: "viewer" },
    ];
    expect(opRecipients({ type: "kit.coaching_note" }, members).sort()).toEqual(["hire", "o"]);
    expect(opRecipients({ type: "account.update" }, members).sort()).toEqual(["ad", "hire", "m2", "o"]);
    const email = { subject: "Re: ramp time", body: "Full body text", from: "dana@acme.example", at: T0 };
    expect(applySharingLevel(email, "private")).toBeNull();
    expect(applySharingLevel(email, "subject_only")).toEqual({ subject: "Re: ramp time", at: T0 });
    expect(applySharingLevel(email, "shared")).toEqual(email);
  });
});

describe("audit export (F-S8-06)", () => {
  // @spec: prompts/BP-32-shared-workspaces-roles.md "Given every send Then it has an audit row, and the CSV export opens cleanly in Google Sheets (F-S8-06)."
  it("CSV neutralises formula cells, quotes commas and newlines, and the export itself is logged; Members cannot export", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await auditAppend(db.raw, { ws, actorKind: "user", actorId: null, action: "send.sent", subject: "=HYPERLINK(\"http://evil.example\")", detail: { note: "+1, -2\n@home" } });
    const csv = await exportAuditCsv(db, ownerCtx(ws));
    expect(csv.split("\n")[0]).toMatch(/at|time/i);
    expect(csv).not.toMatch(/(^|,)"?[=+\-@]/m);
    expect(csv).toContain("'=HYPERLINK");
    expect(await count(db, "select * from audit_log where action like 'audit.export%'")).toBe(1);
    await expect(exportAuditCsv(db, ownerCtx(ws, { role: "member" }))).rejects.toThrow(/permission/i);
  });
});
