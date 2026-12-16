// BP-06 tests-first (tests-ahead draft): the account page's evidence (F-S2-04, F-S2-06,
// F-S2-07): cards, stale greying and the draft-input query (AI-41), gap notes, strength words,
// the Wrong flag (learning event, criterion unknown, re-tier, Undo) and "Source no longer
// available" (D159). Evidence strength is the account card's (SCREENS_SPEC §4), as in BP-05b.
//
// Module API these tests fix for the builder:
//   @/lib/accounts/page      readAccountPage(db, ws, accountId) -> { company, headers, rows, cards,
//                              criteria, people, flags, strength: { word, todo } }
//     cards[]    = { cardId, claim, quote, url, publishedAt, ageLabel, stale, sourceGone, wrong, disconfirming }
//     criteria[] = { position, label, state: "met" | "not_met" | "unknown", url, date, strength, gap }
//                  (10 rows; strength "Strong" | "Some" | "None"; gap "We couldn't confirm …" when unknown)
//   @/lib/evidence/cards     draftInputCards(db, ws, accountId) -> cards (BP-07 reads only this;
//                              excludes stale, Wrong-flagged and injection_suspected cards, D161)
//                            flagCardWrong(db, ctx, { claimId, note?, idempotencyId }), undoCardWrong(db, ctx, { claimId, idempotencyId })
//   @/lib/evidence/strength  evidenceStrength(independentSources) -> { word, todo }
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { addIndependentCard, count, idem, researchedAccount, sourceGone } from "../support/account-page";
import { readAccountPage } from "@/lib/accounts/page";
import { draftInputCards, flagCardWrong, undoCardWrong } from "@/lib/evidence/cards";
import { evidenceStrength } from "@/lib/evidence/strength";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const NO_NUMBERS = /%|\bscore\b|\bconfidence\b|\b\d+\s*\/\s*10\b/i;

describe("BP-06 evidence cards (F-S2-06)", () => {
  it("each card carries its claim, verified quote, source URL, date and age", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "Evidence card (F-S2-06): claim, source snippet (the verified quote), date and age")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    expect(page.company).toBe("Acme");
    expect(page.cards).toHaveLength(10);
    for (const c of page.cards) {
      expect(c.quote.length).toBeGreaterThan(0);
      expect(c.url).toMatch(/^https:\/\//);
      expect(c.publishedAt).not.toBeNull();
      expect(c.ageLabel).toMatch(/\d+ (day|days|week|weeks|month|months) old|today/i);
      expect(c.stale).toBe(false);
      expect(c.sourceGone).toBe(false);
    }
  });

  it("a card past its age limit is greyed on the page and never appears in the draft-input query", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT2 "Given a card past its age limit Then it is greyed on the page and never appears in the draft-input query (F-S2-04, AI-41)")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed", { stale: [7] });
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    const stale = page.cards.find((c: { cardId: string }) => c.cardId === s.claims[7]);
    expect(stale?.stale).toBe(true);
    const input = await draftInputCards(db, s.ctx.ws, s.accountId);
    expect(input.map((c: { cardId: string }) => c.cardId)).not.toContain(s.claims[7]);
    expect(input).toHaveLength(9);
  });

  it("the draft-input query also excludes Wrong-flagged cards and injection-suspected sources (D161)", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "One draft-input query (BP-07 reads only this) excludes stale cards, cards flagged Wrong and sources with injection_suspected (D161)")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await db.raw.query("update evidence_claims set flagged_wrong_at = now() where id = $1", [s.claims[2]]);
    await db.raw.query("update sources set injection_suspected = true where id = $1", [s.sources[3]]);
    const ids = (await draftInputCards(db, s.ctx.ws, s.accountId)).map((c: { cardId: string }) => c.cardId);
    expect(ids).not.toContain(s.claims[2]);
    expect(ids).not.toContain(s.claims[3]);
    expect(ids).toHaveLength(8);
  });

  it("the draft-input query never returns another account's cards", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/BUG_PREVENTION.md AI-42 "the evidence of one never attaches to the other")
    db = await openMemoryDb();
    const a = await researchedAccount(db, "seed");
    const b = await researchedAccount(db, "seed", { ctx: a.ctx, domain: "delta.example", name: "Delta" });
    const ids = (await draftInputCards(db, a.ctx.ws, a.accountId)).map((c: { cardId: string }) => c.cardId);
    for (const id of Object.values(b.claims)) expect(ids).not.toContain(id);
  });

  it("a fact that couldn't be confirmed says \"We couldn't confirm …\", never \"N/A\"", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT3 "Given a fact that couldn't be confirmed Then the page says \"We couldn't confirm …\", never \"N/A\"")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed", { unknown: [3, 5] });
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    const unknown = page.criteria.filter((c: { state: string }) => c.state === "unknown");
    expect(unknown.map((c: { position: number }) => c.position)).toEqual([3, 5]);
    for (const c of unknown) {
      expect(c.gap).toMatch(/^We couldn.t confirm \S/);
      expect(c.url).toBeNull();
    }
    expect(JSON.stringify(page)).not.toMatch(/N\/A|undefined/);
  });

  it("\"All 10 criteria\": every criterion met (with source and date), not met (with source) or unknown", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 ACCT.criteria "Each criterion met / not met / unknown with source and date")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed", { unknown: [10] });
    await db.raw.query("update criterion_checks set state = 'not_met' where account_id = $1 and claim_id = $2", [s.accountId, s.claims[9]]);
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    expect(page.criteria.map((c: { position: number }) => c.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const by = Object.fromEntries(page.criteria.map((c) => [c.position, c]));
    expect(by[1]).toMatchObject({ state: "met" });
    expect(by[1].url).toMatch(/^https:/);
    expect(by[1].date).not.toBeNull();
    expect(by[9]).toMatchObject({ state: "not_met" });
    expect(by[9].url).toMatch(/^https:/);
    expect(by[10]).toMatchObject({ state: "unknown", url: null });
    for (const c of page.criteria) expect(c.label.length).toBeGreaterThan(0);
  });

  it("\"Source no longer available\" when the latest re-check of a card's URL is not_found or blocked (D159)", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "\"Source no longer available\" when the source's latest re-check outcome is not_found or blocked (D159)"; CARD.source dead link)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await sourceGone(db, s.ctx.ws, s.sources[2], "not_found");
    await sourceGone(db, s.ctx.ws, s.sources[3], "blocked");
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    const gone = page.cards.filter((c: { sourceGone: boolean }) => c.sourceGone).map((c: { cardId: string }) => c.cardId);
    expect(gone.sort()).toEqual([s.claims[2], s.claims[3]].sort());
  });

  it("disconfirming evidence is shown where present", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "disconfirming evidence shown where present (pre-seed \"What argues against\")")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "pre_seed");
    await db.raw.query("update evidence_claims set disconfirming = true where id = $1", [s.claims[2]]);
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    expect(page.cards.find((c: { cardId: string }) => c.cardId === s.claims[2])?.disconfirming).toBe(true);
  });
});

describe("BP-06 evidence strength (F-S2-07)", () => {
  it("2+ independent sources: Strong; 1: Some; none: None; each with what to do, never a number", () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT4 "Given a card with 2 independent sources Then \"Strong\"; 1 source \"Some\"; none \"None\"; no number is shown")
    expect(evidenceStrength(2).word).toBe("Strong");
    expect(evidenceStrength(5).word).toBe("Strong");
    expect(evidenceStrength(1).word).toBe("Some");
    expect(evidenceStrength(0).word).toBe("None");
    for (const n of [0, 1, 2]) {
      const s = evidenceStrength(n);
      expect(s.todo.length).toBeGreaterThan(10);
      expect(`${s.word} ${s.todo}`).not.toMatch(NO_NUMBERS);
    }
  });

  it("on the page: the account's strength is Strong with met evidence from two hosts, Some from one, None without", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/design/FEATURES.md F-S2-07 "Label computed from source count; never a number"; prompts/BP-06 AT4)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed"); // every met card is on acme.example
    expect((await readAccountPage(db, s.ctx.ws, s.accountId)).strength.word).toBe("Some");
    const extra = await addIndependentCard(db, s.ctx.ws, s.accountId, 2);
    await db.raw.query("update criterion_checks set claim_id = $2 where account_id = $1 and claim_id = $3", [s.accountId, extra, s.claims[2]]);
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    expect(page.strength.word).toBe("Strong");
    expect(page.strength.todo.length).toBeGreaterThan(10);
    const none = await researchedAccount(db, "seed", { ctx: s.ctx, domain: "blank.example", name: "Blank", unknown: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    expect((await readAccountPage(db, s.ctx.ws, none.accountId)).strength.word).toBe("None");
    expect(JSON.stringify(page.strength)).not.toMatch(NO_NUMBERS);
  });
});

describe("BP-06 the Wrong flag (CARD.wrong)", () => {
  it("flagging a card Wrong writes a learning event, makes the criterion unknown and re-tiers; Undo restores it", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT5 "Given a user flags a card \"Wrong\" Then a learning event row is written, the criterion becomes unknown and the account is re-tiered"; CARD.wrong)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await db.raw.query("update accounts set tier = 'A' where id = $1", [s.accountId]);
    const audit0 = await count(db, "select 1 from audit_log");
    const r = await flagCardWrong(db, s.ctx, { claimId: s.claims[1], note: "They moved off spreadsheets last year", idempotencyId: idem("wrong") });
    expect(r.ok).toBe(true);
    expect(await count(db, "select 1 from events where type = 'evidence_wrong' and account_id = $1", [s.accountId])).toBe(1);
    const ev = await db.query<{ payload: Record<string, unknown>; actor_kind: string }>("select payload, actor_kind from events where type = 'evidence_wrong'");
    expect(JSON.stringify(ev.rows[0].payload)).toContain(s.claims[1]);
    expect(ev.rows[0].actor_kind).toBe("user");
    expect(await count(db, "select 1 from evidence_claims where id = $1 and flagged_wrong_at is not null", [s.claims[1]])).toBe(1);
    const check = await db.query<{ state: string }>(
      "select k.state from criterion_checks k join icp_criteria c on c.id = k.criterion_id where k.account_id = $1 and c.position = 1",
      [s.accountId],
    );
    expect(check.rows[0].state).toBe("unknown");
    // #1 is required at seed: the account can no longer be tier A
    expect((await db.query<{ tier: string }>("select tier from accounts where id = $1", [s.accountId])).rows[0].tier).not.toBe("A");
    expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect((await draftInputCards(db, s.ctx.ws, s.accountId)).map((c: { cardId: string }) => c.cardId)).not.toContain(s.claims[1]);

    const u = await undoCardWrong(db, s.ctx, { claimId: s.claims[1], idempotencyId: idem("undo") });
    expect(u.ok).toBe(true);
    const again = await db.query<{ state: string }>(
      "select k.state from criterion_checks k join icp_criteria c on c.id = k.criterion_id where k.account_id = $1 and c.position = 1",
      [s.accountId],
    );
    expect(again.rows[0].state).toBe("met");
    // the learning log is append-only: Undo adds, never deletes
    expect(await count(db, "select 1 from events where account_id = $1", [s.accountId])).toBeGreaterThanOrEqual(1);
  });

  it("flagging twice with one idempotency id writes one event", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/ARCHITECTURE_V2_INTEGRITY.md idempotent actions)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const key = idem("wrong");
    await flagCardWrong(db, s.ctx, { claimId: s.claims[4], idempotencyId: key });
    await flagCardWrong(db, s.ctx, { claimId: s.claims[4], idempotencyId: key });
    expect(await count(db, "select 1 from events where type = 'evidence_wrong'")).toBe(1);
  });

  it("v1: a Viewer cannot flag a card", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 critical "every control here is the Owner's"; D118)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const r = await flagCardWrong(db, { ...s.ctx, role: "viewer" }, { claimId: s.claims[4], idempotencyId: idem("wrong") });
    expect(r).toMatchObject({ ok: false, code: "forbidden" });
    expect(await count(db, "select 1 from events")).toBe(0);
  });
});
