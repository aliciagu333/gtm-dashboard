// BP-06 tests-first (tests-ahead draft): agent 5, the Hypothesis + Why writer (F-S2-22), with
// permission-limited proof and the code gate that keeps an account without sourced Why them
// and Why now out of review (AGENTS §0 rule 8, §3 agent 5).
//
// Module API these tests fix for the builder:
//   @/lib/agents/why-writer  runWhyWriter(db, { write }, { ws, accountId, nowMs }) ->
//       { ok: true } | { ok: false, gaps: string[] }   (the account is then held at tier B/C)
//     write(input) -> raw model JSON (AGENTS §3 agent 5 "Out"): { hypothesis, why_them: { text,
//       card_ids }, why_now: { text, card_ids, trigger_age_days }, why_you: { text, proof_id,
//       permission } | (pre-seed) what_youd_build: { text, card_ids } + what_argues_against:
//       { text, card_ids } or "none found", strength, decision_headline }
//     input = { stage, cards: { cardId, claim, quote, url, publishedAt }[], proof: { proofId,
//       outcome, permission, customer? }[] (customer only when permission is "named") , ... }
//     Code validates: every row cites >= 1 card of THIS account that is fresh, not Wrong and not
//     injection-suspected; Why now inside the trigger window; proof within its permission;
//     pre-seed never claims proof. Writes account_hypotheses.
//   @/lib/accounts/review-gate  markReadyForReview(db, ctx, { accountId, idempotencyId })
//   @/lib/accounts/page          readAccountPage(db, ws, accountId) -> { headers: { whyNow, whyThem,
//     bestPerson: { text, cardId, gap } }, rows: { label, text, cardIds }[] (Why them, Why now,
//     then Why you or What you'd build together + What argues against), ... }
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, idem, personOn, proofItem, researchedAccount, type Researched } from "../support/account-page";
import { runWhyWriter } from "@/lib/agents/why-writer";
import { markReadyForReview } from "@/lib/accounts/review-gate";
import { readAccountPage } from "@/lib/accounts/page";
import { nowMs } from "@/lib/clock";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

type Input = { stage: string; cards: { cardId: string; claim: string; quote: string; url: string }[]; proof: { proofId: string; outcome: string; permission: string; customer?: string }[] };

/** A well-formed seed output citing the account's cards (#1 + #6 them, #7 now). */
function seedOutput(s: Researched, proofId: string | null, over: Record<string, unknown> = {}) {
  return {
    hypothesis: "Acme closes its books by hand and is hiring to keep up",
    why_them: { text: "They reconcile invoices by hand across two systems", card_ids: [s.claims[1], s.claims[6]] },
    why_now: { text: "They posted a second reconciliation analyst role", card_ids: [s.claims[7]], trigger_age_days: 5 },
    why_you: { text: "A similar team closed its month in 3 days", proof_id: proofId, permission: "named" },
    strength: "Strong",
    decision_headline: "Reach out to Acme this week",
    ...over,
  };
}
const writer = (out: unknown, seen: Input[] = []) => ({
  write: async (input: Input) => {
    seen.push(input);
    return out;
  },
});
async function queued(d: Db, s: Researched) {
  await d.raw.query("update accounts set status = 'watch' where id = $1", [s.accountId]);
  await d.raw.query("update accounts set status = 'queued', tier = 'A' where id = $1", [s.accountId]);
}

describe("BP-06 agent 5: Hypothesis + Why writer (F-S2-22)", () => {
  it("a valid seed output is stored with each row tied to its card", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/AGENTS.md §3 agent 5 "Pass: each row cites at least 1 card"; prompt scope agent 5)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const proof = await proofItem(db, s.ctx.ws, { customer: "Northwind", outcome: "Month-end close in 3 days", permission: "named" });
    const r = await runWhyWriter(db, writer(seedOutput(s, proof)), { ws: s.ctx.ws, accountId: s.accountId, nowMs: nowMs() });
    expect(r.ok).toBe(true);
    const h = await db.query<{ sentence: string; them: string; now: string; proof: string }>(
      "select sentence, why_them_claim as them, why_now_claim as now, why_you_proof as proof from account_hypotheses where account_id = $1",
      [s.accountId],
    );
    expect(h.rows).toEqual([{ sentence: "Acme closes its books by hand and is hiring to keep up", them: s.claims[1], now: s.claims[7], proof }]);
  });

  it("an account without a sourced Why now is refused for review and held at tier B or C with the gap shown", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT6 "Given an account without a sourced Why them or Why now When marked ready for review Then it is refused and stays at tier B or C with the gap shown")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await queued(db, s);
    await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane@acme.example", status: "valid" });
    const r = await runWhyWriter(db, writer(seedOutput(s, null, { why_now: { text: "They seem busy", card_ids: [], trigger_age_days: null } })), { ws: s.ctx.ws, accountId: s.accountId, nowMs: nowMs() });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.gaps.join(" ")).toMatch(/why now/i);
    const m = await markReadyForReview(db, s.ctx, { accountId: s.accountId, idempotencyId: idem("ready") });
    expect(m.ok).toBe(false);
    const a = await db.query<{ tier: string; status: string }>("select tier, status from accounts where id = $1", [s.accountId]);
    expect(["B", "C"]).toContain(a.rows[0].tier);
    expect(a.rows[0].status).toBe("queued");
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    expect(page.headers.whyNow.cardId).toBeNull();
    expect(page.headers.whyNow.gap).toMatch(/^We couldn.t confirm/);
  });

  it("the same for a missing Why them", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT6; AGENTS §3 agent 5 "Fail: if Why them or Why now is missing ...")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await queued(db, s);
    const r = await runWhyWriter(db, writer(seedOutput(s, null, { why_them: null })), { ws: s.ctx.ws, accountId: s.accountId, nowMs: nowMs() });
    expect(r.ok).toBe(false);
    expect((await markReadyForReview(db, s.ctx, { accountId: s.accountId, idempotencyId: idem("ready") })).ok).toBe(false);
    expect((await readAccountPage(db, s.ctx.ws, s.accountId)).headers.whyThem.gap).toMatch(/^We couldn.t confirm/);
  });

  it("a row citing a card of another account, a stale card or an unknown id does not count as sourced", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/AGENTS.md §3 agent 5 "Facts come only from cards"; BUG_PREVENTION AI-42 (evidence of one account never attaches to another), AI-41)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed", { stale: [7] });
    const other = await researchedAccount(db, "seed", { ctx: s.ctx, domain: "other.example", name: "Other" });
    for (const ids of [[other.claims[7]], [s.claims[7]], ["00000000-0000-4000-8000-000000000000"]]) {
      const r = await runWhyWriter(db, writer(seedOutput(s, null, { why_now: { text: "Hiring now", card_ids: ids, trigger_age_days: 5 } })), { ws: s.ctx.ws, accountId: s.accountId, nowMs: nowMs() });
      expect(r.ok).toBe(false);
    }
    expect(await count(db, "select 1 from account_hypotheses where account_id = $1 and why_now_claim is not null", [s.accountId])).toBe(0);
  });

  it("malformed model output (extra keys, wrong types, a URL in a row) is rejected, not stored", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/AGENTS.md §0 (code validates every model output); BUG_PREVENTION AI-08, AI-09)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const bad = [
      "not json",
      { ...seedOutput(s, null), extra: "x" },
      seedOutput(s, null, { why_them: { text: 42, card_ids: [s.claims[1]] } }),
      seedOutput(s, null, { why_them: { text: "See https://evil.example now", card_ids: [s.claims[1]] } }),
      seedOutput(s, null, { hypothesis: "x ".repeat(40) }), // over 15 words
    ];
    for (const out of bad) {
      const r = await runWhyWriter(db, writer(out), { ws: s.ctx.ws, accountId: s.accountId, nowMs: nowMs() });
      expect(r.ok).toBe(false);
    }
    expect(await count(db, "select 1 from account_hypotheses")).toBe(0);
  });

  it("pre-seed: the third row is \"What you'd build together\", \"What argues against\" is present, and no proof is claimed", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT7 "Given a pre-seed account Then the third row reads \"What you'd build together\" and a \"What argues against\" row is present; no proof claim appears")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "pre_seed");
    await proofItem(db, s.ctx.ws, { customer: "Northwind", outcome: "Close in 3 days", permission: "named" });
    const seen: Input[] = [];
    const out = {
      hypothesis: "Acme loses days each month to manual reconciliation",
      why_them: { text: "Their team reconciles invoices by hand", card_ids: [s.claims[1], s.claims[4]] },
      why_now: { text: "They asked about reconciliation tools last week", card_ids: [s.claims[9]], trigger_age_days: 7 },
      what_youd_build: { text: "A reconciliation check that flags mismatches daily", card_ids: [s.claims[1]] },
      what_argues_against: { text: "They may already use an ERP add-on", card_ids: [s.claims[2]] },
      strength: "Some",
      decision_headline: "Ask Acme for a 20-minute call",
    };
    const r = await runWhyWriter(db, writer(out, seen), { ws: s.ctx.ws, accountId: s.accountId, nowMs: nowMs() });
    expect(r.ok).toBe(true);
    expect(seen[0].proof).toEqual([]); // pre-seed never claims proof: the writer is not even given any
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    const labels = page.rows.map((x: { label: string }) => x.label);
    expect(labels[2]).toBe("What you'd build together");
    expect(labels).toContain("What argues against");
    expect(labels).not.toContain("Why you");
    expect(JSON.stringify(page.rows)).not.toContain("Northwind");
    expect(await count(db, "select 1 from account_hypotheses where account_id = $1 and why_you_proof is not null", [s.accountId])).toBe(0);
  });

  it("pre-seed: a why_you proof row in the output is rejected", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/AGENTS.md §3 agent 5 "Pre-seed never claims proof")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "pre_seed");
    const proof = await proofItem(db, s.ctx.ws, { customer: "Northwind", outcome: "Close in 3 days", permission: "named" });
    const r = await runWhyWriter(db, writer(seedOutput(s, proof, { why_now: { text: "Asked last week", card_ids: [s.claims[9]], trigger_age_days: 7 } })), { ws: s.ctx.ws, accountId: s.accountId, nowMs: nowMs() });
    expect(r.ok).toBe(false);
  });

  it("\"What argues against\" may be \"none found\" with a note; it is stored as against_none_found", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/AGENTS.md §3 agent 5 "what_argues_against {text, card_ids, or \"none found\"}"; DATA_MODEL §3b account_hypotheses against_none_found)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "pre_seed");
    const r = await runWhyWriter(
      db,
      writer({
        hypothesis: "Acme loses days each month to manual reconciliation",
        why_them: { text: "Their team reconciles invoices by hand", card_ids: [s.claims[1]] },
        why_now: { text: "They asked about tools last week", card_ids: [s.claims[9]], trigger_age_days: 7 },
        what_youd_build: { text: "A daily mismatch check", card_ids: [s.claims[1]] },
        what_argues_against: "none found",
        strength: "Some",
        decision_headline: "Ask Acme for a call",
      }),
      { ws: s.ctx.ws, accountId: s.accountId, nowMs: nowMs() },
    );
    expect(r.ok).toBe(true);
    expect(await count(db, "select 1 from account_hypotheses where account_id = $1 and against_none_found", [s.accountId])).toBe(1);
  });

  it("an \"anonymized\" proof item: the Why you row never names the customer, and the writer is never told the name", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT8 "Given a proof item with \"anonymized\" permission When the Why you row is written Then the customer is not named")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const proof = await proofItem(db, s.ctx.ws, { customer: "Northwind Traders", outcome: "Month-end close in 3 days", permission: "anonymized" });
    const seen: Input[] = [];
    const named = await runWhyWriter(
      db,
      writer(seedOutput(s, proof, { why_you: { text: "Northwind Traders closed its month in 3 days", proof_id: proof, permission: "anonymized" } }), seen),
      { ws: s.ctx.ws, accountId: s.accountId, nowMs: nowMs() },
    );
    expect(named.ok).toBe(false); // naming an anonymized customer is refused
    expect(JSON.stringify(seen[0].proof)).not.toContain("Northwind");
    const ok = await runWhyWriter(
      db,
      writer(seedOutput(s, proof, { why_you: { text: "A finance team like yours closed its month in 3 days", proof_id: proof, permission: "anonymized" } })),
      { ws: s.ctx.ws, accountId: s.accountId, nowMs: nowMs() },
    );
    expect(ok.ok).toBe(true);
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    expect(JSON.stringify(page)).not.toContain("Northwind");
  });

  it("a proof item with permission \"none\" is never offered to the writer", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/DATA_MODEL.md §3b proof_items "drafts never name above the permission level")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await proofItem(db, s.ctx.ws, { customer: "Secret Co", outcome: "Saved 40 hours", permission: "none" });
    const seen: Input[] = [];
    await runWhyWriter(db, writer(seedOutput(s, null), seen), { ws: s.ctx.ws, accountId: s.accountId, nowMs: nowMs() });
    expect(JSON.stringify(seen[0])).not.toContain("Secret Co");
    expect(JSON.stringify(seen[0])).not.toContain("Saved 40 hours");
  });
});
