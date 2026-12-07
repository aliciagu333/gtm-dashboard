// UI-91 (home BP-04a): Back, refresh or double submit in the setup wizard never repeats a create.
// Every step is idempotent through the action wrapper (a key per step and workspace), and the
// wizard reads its state from the database. v1 (D118, D167): exactly one workspace, one Owner
// membership and one product profile; the seat and invite case is re-tested in BP-32.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf, owner, auditCount } from "../support/setup";
import { ackDataNotice, confirmProfile, readSetupState, saveTextDraft } from "../../src/lib/setup/actions";
import { createSetupRegistry, registerSetupSteps } from "../../src/lib/setup/registry";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const TEXT = "We sell docs search. Support teams buy it. They answer faster.";
const n = async (d: Db, sql: string) => Number((await d.query<{ n: number }>(sql)).rows[0].n);

describe("UI-91 setup wizard steps are idempotent", () => {
  it("a double-submitted notice acknowledgement writes once", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const before = await db.changeCounter();
    const [a, b] = await Promise.all([ackDataNotice(db, owner(ws)), ackDataNotice(db, owner(ws))]);
    expect(a.ok && b.ok).toBe(true);
    expect([a, b].filter((r) => r.ok && r.applied)).toHaveLength(1);
    expect(await auditCount(db, "setup.notice.ack")).toBe(1);
    expect(await db.changeCounter()).toBe(before + 1);
    // Pressing it again later (Back to the notice, then "I understand") changes nothing.
    const again = await ackDataNotice(db, owner(ws));
    expect(again.ok && !again.applied).toBe(true);
    expect(await auditCount(db, "setup.notice.ack")).toBe(1);
  });

  it("a double-clicked Continue on the text path and a double-clicked Looks right each write once", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await ackDataNotice(db, owner(ws));
    const s0 = await readSetupState(db, ws);
    await Promise.all([saveTextDraft(db, owner(ws), { text: TEXT, base: s0.version }), saveTextDraft(db, owner(ws), { text: TEXT, base: s0.version })]);
    expect(await auditCount(db, "setup.company.draft")).toBe(1);
    const s1 = await readSetupState(db, ws);
    const fields = { product: "Docs search", customer: "Support teams", value: "They answer faster", offering_kind: "product" as const };
    await Promise.all([confirmProfile(db, owner(ws), { fields, base: s1.version }), confirmProfile(db, owner(ws), { fields, base: s1.version })]);
    expect(await auditCount(db, "setup.company.confirm")).toBe(1);
    expect(await n(db, "select count(*)::int as n from workspaces")).toBe(1);
    expect(await n(db, "select count(*)::int as n from memberships where role = 'owner' and status <> 'removed'")).toBe(1);
    expect(await n(db, "select count(*)::int as n from workspaces where product_profile is not null")).toBe(1);
  });

  it("an edit after Back is saved, and switching back to an earlier answer is saved too (no stale key)", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await ackDataNotice(db, owner(ws));
    await saveTextDraft(db, owner(ws), { text: TEXT, base: (await readSetupState(db, ws)).version });
    const A = { product: "Docs search", customer: "Support teams", value: "They answer faster", offering_kind: "product" as const };
    const B = { ...A, customer: "Support leads" };
    for (const f of [A, B, A, B]) {
      const r = await confirmProfile(db, owner(ws), { fields: f, base: (await readSetupState(db, ws)).version });
      expect(r.ok && r.applied).toBe(true);
      expect((await readSetupState(db, ws)).profile).toMatchObject(f);
    }
    expect(await n(db, "select count(*)::int as n from workspaces where product_profile is not null")).toBe(1);
  });

  it("a stale tab's answer from an older state does not overwrite a newer one silently", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await ackDataNotice(db, owner(ws));
    await saveTextDraft(db, owner(ws), { text: TEXT, base: (await readSetupState(db, ws)).version });
    const stale = (await readSetupState(db, ws)).version;
    const A = { product: "Docs search", customer: "Support teams", value: "They answer faster", offering_kind: "product" as const };
    expect((await confirmProfile(db, owner(ws), { fields: A, base: stale })).ok).toBe(true);
    const r = await confirmProfile(db, owner(ws), { fields: { ...A, value: "Older answer" }, base: stale });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("version_conflict");
    expect((await readSetupState(db, ws)).profile).toMatchObject(A);
  });

  it("working out where setup resumes reads saved data only and never writes", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const reg = createSetupRegistry();
    registerSetupSteps(reg, db);
    const before = await db.changeCounter();
    for (let i = 0; i < 3; i++) {
      await reg.resumeAt({ ws });
      await readSetupState(db, ws);
    }
    expect(await db.changeCounter()).toBe(before);
    expect(await n(db, "select count(*)::int as n from audit_log")).toBe(0);
  });
});
