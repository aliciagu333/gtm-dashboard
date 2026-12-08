// BP-32 acceptance: proposals to the Owner (F-S3-11, F-S8-17). Moved unchanged out of
// bp-32-team.test.ts (D657) because it seeds BP-07's sequences table; it runs on main once BP-07 is
// passing (tests/ci-exclusions.json needsProvider).
//
// Seams (D654): @/lib/shared/proposals proposeForApproval(db, ctx, { sequenceId, before, after, nowMs }); listWaiting(db, { ws, nowMs });
//   getProposal(db, { sequenceId }); returnProposal(db, ctx, { sequenceId, note, nowMs }); nudge(db, ctx, { sequenceId, nowMs }); heldFromBulk(db, sequenceId)
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, DAY, ownerCtx, wsOf, seedAccount } from "../support/later";
import { proposeForApproval, listWaiting, getProposal, returnProposal, nudge, heldFromBulk } from "@/lib/shared/proposals";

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
