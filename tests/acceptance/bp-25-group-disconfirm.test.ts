// BP-25 tests-first (tests-ahead draft): the buying-group view for Series A+ sellers (F-S2-05
// Should, built on BP-06's contact finder, no second finder) and the disconfirming-evidence field
// (F-S2-21, D583): a database rule on queued -> awaiting_owner and on every approval path.
//
// Module API these tests fix for the builder:
//   @/lib/accounts/buying-group
//     readBuyingGroup(db, ws, accountId) -> { shown: boolean, roles: { role, name, title, sourceUrl }[], missing: string[], text: string | null }
//       shown only at Series A+; reads what BP-06's contact finder stored (people + cards), no web call;
//       `text` names the missing roles when fewer than 3 are found.
//   @/lib/accounts/disconfirm
//     setAgainst(db, ctx, { accountId, claimId, idempotencyId }) -> ActionResult (DISCONF.set; against_claim; audit row)
//     markNoneFound(db, ctx, { accountId, note?, idempotencyId }) -> ActionResult (DISCONF.none; audit row)
//       accepted only when the researcher (BP-05a agent 3) logged at least 2 counter-evidence
//       searches for the account, or with a founder note; otherwise code "counter_searches_missing"
//   Database rule: no queued -> awaiting_owner and no approval (single or bulk) without
//   account_hypotheses.against_claim or against_none_found. BP-09: approveSequence code
//   "disconfirm_missing"; bulk holds back with HOLD_LABELS.disconfirm_missing = "One more answer needed".
//   Upgrade: approved and in-sequence accounts are untouched.
//   NOTE for the builder: BP-09's tests/support/approval.ts seeds (seedSequence / seedFit) must be
//   widened to write a card with against_none_found = true and a note, or BP-09's approval tests
//   stop passing once this rule lands (support change, D145; no test changes).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { NOW, clearAgainst, count, fakeWeb, forceStatus, idem, insertClaim, insertSource, key, modelSeams, teamPage, finderDeps, type GroupPerson } from "../support/research-extras";
import { researchedAccount, dohFixture } from "../support/account-page";
import { approverCtx, seedEligible } from "../support/approval";
import { withStage, completeStep0 } from "../support/research-engine";
import { readBuyingGroup } from "@/lib/accounts/buying-group";
import { setAgainst, markNoneFound } from "@/lib/accounts/disconfirm";
import { runContactFinder } from "@/lib/agents/contact-finder";
import { createEmailVerifier } from "@/lib/verify/email";
import { runResearcher } from "@/lib/research/researcher";
import { upsertAccount } from "@/lib/research/accounts";
import { approveSequence } from "@/lib/approval/approve";
import { openBulkSummary } from "@/lib/approval/bulk";
import { HOLD_LABELS } from "@/lib/approval/rules";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const owner = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
const GROUP: GroupPerson[] = [
  { name: "Jane Lee", title: "Head of Finance", role_tag: "champion", function: "finance" },
  { name: "Priya Shah", title: "Chief Financial Officer", role_tag: "economic_buyer", function: "finance" },
  { name: "Wei Chen", title: "VP Operations", role_tag: "user_lead", function: "operations" },
];
const verifier = () => createEmailVerifier({ doh: dohFixture({ "acme.example": ["10 mx.acme.example."] }).transport });

describe("BP-25 buying-group view (F-S2-05 Should)", () => {
  it("a Series A+ account shows at least 3 roles, each with a non-LinkedIn source, from BP-06's finder and no new web call", async () => {
    // @spec: prompts/BP-25-research-extras.md "Given a Series A+ account Then the buying-group view shows ≥3 roles when available, each with a source, and names the missing roles (F-S2-05)"
    db = await openMemoryDb();
    const s = await researchedAccount(db, "series_a_plus");
    const { web, deps } = finderDeps(db, s.ctx.ws, [teamPage("acme.example", "Acme", GROUP)], GROUP, verifier());
    await runContactFinder(db, deps, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    const calls = web.calls.length;
    const g = await readBuyingGroup(db, s.ctx.ws, s.accountId);
    expect(web.calls.length).toBe(calls);
    expect(g.shown).toBe(true);
    expect(g.roles.length).toBeGreaterThanOrEqual(3);
    expect(g.roles.map((r: { role: string }) => r.role).sort()).toEqual(["champion", "economic_buyer", "user_lead"]);
    for (const r of g.roles) {
      expect(r.sourceUrl).toBe("https://acme.example/team");
      expect(r.sourceUrl).not.toMatch(/linkedin\.com|lnkd\.in/);
    }
    for (const r of g.roles) expect(g.missing).not.toContain(r.role);
  });

  it("with fewer than 3 roles it says which are missing", async () => {
    // @spec: prompts/BP-25-research-extras.md "| GROUP.view | Buying-group section | Owner | Series A+ account | Opens it | Roles found and missing with sources | None | Fewer than 3 roles: says which are missing |"
    db = await openMemoryDb();
    const s = await researchedAccount(db, "series_a_plus");
    const two = GROUP.slice(0, 2);
    const { deps } = finderDeps(db, s.ctx.ws, [teamPage("acme.example", "Acme", two)], two, verifier());
    await runContactFinder(db, deps, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    const g = await readBuyingGroup(db, s.ctx.ws, s.accountId);
    expect(g.roles).toHaveLength(2);
    expect(g.missing.length).toBeGreaterThanOrEqual(1);
    expect(g.text).not.toBeNull();
    expect(await count(db, "select 1 from people")).toBe(2);
  });

  it("is a Series A+ view only", async () => {
    // @spec: docs/design/SCREENS_SPEC.md "**Series A+:** a tier filter, plus a Buying group section on the account"
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    expect((await readBuyingGroup(db, s.ctx.ws, s.accountId)).shown).toBe(false);
  });
});

describe("BP-25 disconfirming evidence before approval (F-S2-21, D583)", () => {
  async function againstClaim(d: Db, ws: string, domain: string): Promise<string> {
    const src = await insertSource(d, ws, {
      url: `https://reviews.example/${domain}`,
      snapshot_text: `A reviewer says ${domain} already built its own invoice matching tool in house.`,
    });
    return insertClaim(d, ws, src, { subject: domain, quote: "already built its own invoice matching tool in house", disconfirming: true });
  }

  it("without against_claim or none found, single approval is refused and bulk holds it back as One more answer needed", async () => {
    // @spec: prompts/BP-25-research-extras.md "accounts already awaiting_owner show \"One more answer needed\" and are held back from bulk approve with that reason"
    db = await openMemoryDb();
    const held = await seedEligible(db, { domain: "held.example.com" });
    await seedEligible(db, { domain: "ready.example.com" });
    await clearAgainst(db, held.accountId);
    expect(HOLD_LABELS.disconfirm_missing).toBe("One more answer needed");
    const single = await approveSequence(db, approverCtx(held.ws), { sequenceId: held.sequenceId, version: 1, nowMs: NOW });
    expect(single).toMatchObject({ ok: false, code: "disconfirm_missing" });
    const sum = await openBulkSummary(db, approverCtx(held.ws), { nowMs: NOW });
    if (!sum.ok) throw new Error(sum.message);
    expect(sum.data!.eligible.map((e: { company: string }) => e.company)).toEqual(["ready.example.com"]);
    expect(sum.data!.heldBack.find((h: { company: string }) => h.company === "held.example.com")?.label).toBe("One more answer needed");
    expect(await count(db, "select 1 from approvals")).toBe(0);
  });

  it("the database refuses queued -> awaiting_owner without the field", async () => {
    // @spec: docs/DECISIONS.md "Now a database rule on queued → awaiting_owner and in every approve path (bulk included) requires `against_claim` or `against_none_found`"
    db = await openMemoryDb();
    const s = await seedEligible(db, { domain: "queued.example.com" });
    await clearAgainst(db, s.accountId);
    await forceStatus(db, s.accountId, "queued");
    await expect(db.raw.query("update accounts set status = 'awaiting_owner' where id = $1", [s.accountId])).rejects.toThrow(/against|disconfirm|one more answer/i);
    expect((await db.query<{ status: string }>("select status from accounts where id = $1", [s.accountId])).rows[0].status).toBe("queued");
  });

  it("filling What argues against saves the claim with an audit row and unblocks approval", async () => {
    // @spec: prompts/BP-25-research-extras.md "| DISCONF.set | \"What argues against\" field | Owner | Card before approval | Fills it | Saved | against_claim; audit row |"
    db = await openMemoryDb();
    const s = await seedEligible(db, { domain: "against.example.com" });
    await clearAgainst(db, s.accountId);
    const claim = await againstClaim(db, s.ws, "against.example.com");
    const audits = await count(db, "select 1 from audit_log");
    expect((await setAgainst(db, owner(s.ws), { accountId: s.accountId, claimId: claim, idempotencyId: key() })).ok).toBe(true);
    expect(await count(db, "select 1 from account_hypotheses where account_id = $1 and against_claim = $2", [s.accountId, claim])).toBe(1);
    expect(await count(db, "select 1 from audit_log")).toBe(audits + 1);
    expect((await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: NOW })).ok).toBe(true);
  });

  it("none found needs 2 logged counter-searches or a note, and says why when refused", async () => {
    // @spec: prompts/BP-25-research-extras.md "| DISCONF.none | \"None found\" with note | Owner | Card before approval | Marks it | Saved | against_none_found; audit row | Fewer than 2 logged counter-searches and no note: refused with the reason |"
    db = await openMemoryDb();
    const s = await seedEligible(db, { domain: "nonefound.example.com" });
    await clearAgainst(db, s.accountId);
    const refused = await markNoneFound(db, owner(s.ws), { accountId: s.accountId, idempotencyId: key() });
    expect(refused).toMatchObject({ ok: false, code: "counter_searches_missing" });
    if (!refused.ok) expect(refused.message.length).toBeGreaterThan(0);
    expect(await count(db, "select 1 from account_hypotheses where account_id = $1 and against_none_found", [s.accountId])).toBe(0);
    const noted = await markNoneFound(db, owner(s.ws), { accountId: s.accountId, note: "Checked their reviews and forum: nothing argues against.", idempotencyId: key() });
    expect(noted.ok).toBe(true);
    const row = await db.query<{ f: boolean; note: string }>("select against_none_found as f, against_none_note as note from account_hypotheses where account_id = $1", [s.accountId]);
    expect(row.rows[0]).toEqual({ f: true, note: "Checked their reviews and forum: nothing argues against." });
    expect((await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: NOW })).ok).toBe(true);
  });

  it("none found without a note is accepted once the researcher logged its 2 counter-evidence searches", async () => {
    // @spec: docs/spec/AGENTS.md "Run at least 2 counter-evidence searches."
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    await completeStep0(db, ctx, "seed");
    const a = await upsertAccount(db, ctx, { domain: "researched.example", name: "Researched", idempotencyId: idem("a") });
    if (!a.ok || !a.data) throw new Error("account");
    const accountId = (a.data as { accountId: string }).accountId;
    const web = fakeWeb(db, ctx.ws, []);
    const out = await runResearcher(db, { research: web.client, sources: web.sources, qx: web.qx, ...modelSeams() }, { ws: ctx.ws, accountId, nowMs: NOW });
    expect(out.trace.filter((t: { kind: string }) => t.kind === "counter_search").length).toBeGreaterThanOrEqual(2);
    expect((await markNoneFound(db, owner(ctx.ws), { accountId, idempotencyId: key() })).ok).toBe(true);
    expect(await count(db, "select 1 from account_hypotheses where account_id = $1 and against_none_found", [accountId])).toBe(1);
  });

  it("the upgrade leaves approved and in-sequence accounts untouched", async () => {
    // @spec: docs/DECISIONS.md "Upgrade: approved and in-sequence accounts untouched"
    db = await openMemoryDb();
    const s = await seedEligible(db, { domain: "approved.example.com" });
    expect((await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: NOW })).ok).toBe(true);
    await clearAgainst(db, s.accountId);
    await db.raw.query("update accounts set tier = 'B' where id = $1", [s.accountId]);
    expect((await db.query<{ status: string }>("select status from accounts where id = $1", [s.accountId])).rows[0].status).toBe("approved");
    await forceStatus(db, s.accountId, "in_sequence");
    await db.raw.query("update accounts set tier = 'A' where id = $1", [s.accountId]);
    expect((await db.query<{ status: string }>("select status from accounts where id = $1", [s.accountId])).rows[0].status).toBe("in_sequence");
  });
});
