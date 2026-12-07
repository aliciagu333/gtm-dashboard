// BP-29 acceptance: saved views (F-S8-08, D620) and bulk triage that can never approve or send.
// Bulk calls the single-item handlers, so the Account state machine still refuses what it refuses.
//
// Seams (D624):
//   @/lib/views/saved  saveView(db, ctx, { name, kind, filters, sort }) -> ActionResult<{ id }>;
//                      openView(db, { ws, id }) -> { filters, sort, dropped: string[], notice: string | null };
//                      VIEW_LIMIT (50)
//   @/lib/bulk/triage  BULK_ACTIONS; runBulk(db, ctx, { action, kind, ids, reason?, estimateSeen?, nowMs })
//                      -> { ok, code?, applied: string[], refused: { id, reason }[], batches, estimate? }
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, count, ownerCtx, seedAccount, wsOf } from "../support/later";
import { saveView, openView, VIEW_LIMIT } from "@/lib/views/saved";
import { BULK_ACTIONS, runBulk } from "@/lib/bulk/triage";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("bulk never approves or sends (F-S8-08, D620)", () => {
  // @spec: prompts/BP-29-extras-selfhost-purge.md "Given bulk actions Then approve and send are never offered, and the action layer refuses them if called (F-S8-08)."
  it("the action list is exactly skip / later / research again; any other name is refused and changes nothing", async () => {
    expect([...BULK_ACTIONS].sort()).toEqual(["later", "research_again", "skip"]);
    db = await openMemoryDb();
    const a = await seedAccount(db, { status: "awaiting_owner" });
    const before = await db.query("select id, status, snoozed_until from accounts order by id");
    const audits = await count(db, "select * from audit_log");
    for (const action of ["approve", "approve_sequence", "send", "send_now", "mark_sent", "reply", "Approve", " approve"]) {
      const r = await runBulk(db, ownerCtx(a.ws), { action, kind: "accounts", ids: [a.accountId], nowMs: T0 } as never);
      expect(r, action).toMatchObject({ ok: false, code: "not_allowed" });
    }
    expect((await db.query("select id, status, snoozed_until from accounts order by id")).rows).toEqual(before.rows);
    expect(await count(db, "select * from sends")).toBe(0);
    expect(await count(db, "select * from audit_log")).toBe(audits);
  });

  // @spec: prompts/BP-29-extras-selfhost-purge.md "Given a selection of 500 rows When bulk skip, later or research again runs Then rows the state machine refuses are untouched and listed, the cost estimate shows before research again, and no approve, send or mark-sent name is accepted by the bulk endpoint (F-S8-08, D620)."
  it("500 rows: refused rows are untouched and listed with a reason; 100 per batch with one audit row each; 501 is refused", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const ids: string[] = [];
    const locked: string[] = [];
    for (let i = 0; i < 500; i++) {
      const status = i % 25 === 0 ? "in_sequence" : "queued";
      const a = await seedAccount(db, { status, domain: `bulk${i}.example.com` });
      ids.push(a.accountId);
      if (status === "in_sequence") locked.push(a.accountId);
    }
    const audits = await count(db, "select * from audit_log");
    const r = await runBulk(db, ownerCtx(ws), { action: "later", kind: "accounts", ids, nowMs: T0 });
    expect(r.ok).toBe(true);
    expect(r.applied).toHaveLength(480);
    expect(r.refused.map((x: { id: string }) => x.id).sort()).toEqual([...locked].sort());
    for (const x of r.refused) expect((x as { reason: string }).reason).toMatch(/\S/);
    expect(r.batches).toBe(5);
    expect(await count(db, "select * from audit_log")).toBe(audits + 5);
    expect(await count(db, "select * from accounts where id = any($1) and snoozed_until is not null", [locked])).toBe(0);
    expect(await count(db, "select * from accounts where status = 'in_sequence'")).toBe(20);
    expect(await count(db, "select * from accounts where snoozed_until is not null")).toBe(480);
    const extra = await seedAccount(db, { domain: "bulk500.example.com" });
    expect(await runBulk(db, ownerCtx(ws), { action: "later", kind: "accounts", ids: [...ids, extra.accountId], nowMs: T0 })).toMatchObject({ ok: false, code: "too_many" });
  });

  // @spec: prompts/BP-29-extras-selfhost-purge.md "skip takes one of BP-08's four reasons for the whole selection; research again shows BP-03d's bulk estimate first and is refused over the cap"
  it("skip needs one of the four reasons; research again returns the estimate first and is refused over the cap", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await seedAccount(db, { status: "watch" })).accountId);
    expect(await runBulk(db, ownerCtx(ws), { action: "skip", kind: "accounts", ids, nowMs: T0 })).toMatchObject({ ok: false, code: "invalid" });
    expect(await runBulk(db, ownerCtx(ws), { action: "skip", kind: "accounts", ids, reason: "because", nowMs: T0 })).toMatchObject({ ok: false, code: "invalid" });
    const runs = await count(db, "select * from agent_runs");
    const first = await runBulk(db, ownerCtx(ws), { action: "research_again", kind: "accounts", ids, nowMs: T0 });
    expect(first).toMatchObject({ ok: false, code: "needs_estimate" });
    expect(first.estimate).toMatchObject({ accounts: 3 });
    expect(await count(db, "select * from agent_runs")).toBe(runs);
    await db.query("update workspaces set cost_cap_usd = 0.0001 where id = $1", [ws]);
    const over = await runBulk(db, ownerCtx(ws), { action: "research_again", kind: "accounts", ids, estimateSeen: true, nowMs: T0 });
    expect(over).toMatchObject({ ok: false, code: "over_cap" });
    expect(await count(db, "select * from agent_runs")).toBe(runs);
    const viewer = await runBulk(db, ownerCtx(ws, { role: "viewer" }), { action: "later", kind: "accounts", ids, nowMs: T0 });
    expect(viewer).toMatchObject({ ok: false, code: "forbidden" });
  });
});

describe("saved views (F-S8-08, D620)", () => {
  // @spec: prompts/BP-29-extras-selfhost-purge.md "Given a saved view When reopened Then the same filters apply (F-S8-08)."
  it("reopens with the same filters and sort; a filter that no longer exists is dropped with a notice; names are checked; 50 per founder", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const filters = { tier: ["A", "B"], status: ["queued"], segment: "Support teams" };
    const sort = { by: "fit", dir: "desc" };
    const saved = await saveView(db, ownerCtx(ws), { name: "Tier A/B support", kind: "research", filters, sort });
    expect(saved.ok).toBe(true);
    const id = (saved as { data: { id: string } }).data.id;
    expect(await openView(db, { ws, id })).toMatchObject({ filters, sort, dropped: [], notice: null });
    await db.query("update saved_views set filters = filters || '{\"retired_filter\": [\"x\"]}'::jsonb where id = $1", [id]);
    const stale = await openView(db, { ws, id });
    expect(stale.filters).toEqual(filters);
    expect(stale.dropped).toEqual(["retired_filter"]);
    expect(stale.notice).toMatch(/this filter is no longer available/i);
    expect((await saveView(db, ownerCtx(ws), { name: "", kind: "research", filters, sort })).ok).toBe(false);
    expect((await saveView(db, ownerCtx(ws), { name: "x".repeat(61), kind: "research", filters, sort })).ok).toBe(false);
    expect((await saveView(db, ownerCtx(ws), { name: "sql", kind: "research", filters: { "status; drop table accounts": ["x"] }, sort })).ok).toBe(false);
    expect((await saveView(db, ownerCtx(ws), { name: "bad kind", kind: "sends", filters, sort } as never)).ok).toBe(false);
    expect(VIEW_LIMIT).toBe(50);
    for (let i = 1; i < 50; i++) expect((await saveView(db, ownerCtx(ws), { name: `v${i}`, kind: "drafts", filters: {}, sort })).ok).toBe(true);
    expect(await saveView(db, ownerCtx(ws), { name: "one too many", kind: "drafts", filters: {}, sort })).toMatchObject({ ok: false });
    expect(await count(db, "select * from saved_views")).toBe(50);
  });
});

describe("every BP-29 control has a contract row and an e2e test (BR-2)", () => {
  // @spec: prompts/BP-29-extras-selfhost-purge.md "Given any control in the contract When used Then the screen and data change as its row says (BR-2)."
  it("VIEW.save, BULK.triage and NOTIF.toggle are registered and driven by the e2e spec", async () => {
    const { readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const { ROOT } = await import("../support/helpers");
    const reg = JSON.parse(readFileSync(path.join(ROOT, "tests/contracts/registry.json"), "utf8")) as { controls: Array<{ id: string; roles: string[] }> };
    const spec = readFileSync(path.join(ROOT, "tests/e2e/bp-29-extras.spec.ts"), "utf8");
    for (const id of ["VIEW.save", "BULK.triage", "NOTIF.toggle"]) {
      const row = reg.controls.find((c) => c.id === id);
      expect(row?.roles, id).toEqual(["owner"]);
      expect(spec, id).toContain(`@ctl:${id}`);
    }
  });
});
