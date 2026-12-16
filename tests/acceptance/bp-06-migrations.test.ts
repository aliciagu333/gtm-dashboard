// BP-06 tests-first (tests-ahead draft): migrations (D380): the append-only `events` learning
// log with the erase_person() stub, proof_items, account_hypotheses, the new people email
// columns, the upgrade fixture, and the queued -> awaiting_owner guard on BP-05a's account trigger.
//
// Fixed here for the builder:
//   events columns (LEARNING §1, D380): workspace_id, type, account_id, person_id, segment_id,
//     stage, variant_id, prompt_version, config_version, actor_kind, actor_id, subject, payload,
//     source, version, at. UPDATE/DELETE rejected except erase_person(person_id) nulling person_id.
//   people: email_status adds founder_confirmed; email_verified_via (published_source /
//     gmail_history / founder), email_checked_at, email_confirmed_by.
//   @/lib/accounts/review-gate  reviewGateGaps(db, accountId) -> gap codes, of which BP-06 owns
//     "why_them", "why_now", "email" and "stale_criterion" (BP-07 adds its own code).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, rawClient, type Db } from "../support/db";
import { count, personOn, researchedAccount } from "../support/account-page";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { runMigrations } from "../../src/lib/db/migrate";
import { reviewGateGaps } from "@/lib/accounts/review-gate";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const EVENT_COLUMNS = [
  "workspace_id", "type", "account_id", "person_id", "segment_id", "stage", "variant_id", "prompt_version",
  "config_version", "actor_kind", "actor_id", "subject", "payload", "source", "version", "at",
];

async function columns(d: Db, table: string): Promise<string[]> {
  const r = await d.query<{ c: string }>("select column_name as c from information_schema.columns where table_name = $1", [table]);
  return r.rows.map((x) => x.c);
}

async function anEvent(d: Db, ws: string, personId: string | null, accountId: string | null): Promise<string> {
  const r = await d.raw.query<{ id: string }>(
    `insert into events (workspace_id, type, account_id, person_id, stage, actor_kind, subject, payload, source, version, at)
     values ($1, 'evidence_wrong', $2, $3, 'seed', 'user', 'claim', '{"note":"x"}'::jsonb, 'test', 1, now()) returning id`,
    [ws, accountId, personId],
  );
  return r.rows[0].id;
}

describe("BP-06 migrations (D380)", () => {
  it("creates events with every LEARNING §1 field, proof_items and account_hypotheses", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06-account-page-people-evidence.md scope "Migrations (D380): events (... LEARNING §1 fields ...), proof_items, account_hypotheses")
    db = await openMemoryDb();
    const ev = await columns(db, "events");
    for (const c of EVENT_COLUMNS) expect({ c, present: ev.includes(c) }).toEqual({ c, present: true });
    const proof = await columns(db, "proof_items");
    for (const c of ["outcome_metric", "quote", "permission"]) expect(proof).toContain(c);
    const hyp = await columns(db, "account_hypotheses");
    for (const c of ["sentence", "why_them_claim", "why_now_claim", "why_you_proof", "against_claim", "against_none_found"]) expect(hyp).toContain(c);
    // no score, confidence or probability column anywhere new (DATA_MODEL §1)
    for (const t of ["events", "proof_items", "account_hypotheses"]) for (const c of await columns(db, t)) expect(c).not.toMatch(/score|confidence|probability/);
  });

  it("events accepts the LEARNING §1 types plus evidence_wrong, and refuses an unknown type", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "type (the LEARNING §1 events plus `evidence_wrong` for CARD.wrong)")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    for (const t of ["approve", "skip", "edit", "reply", "meeting", "qualified", "commitment", "won", "lost", "deliverability", "no_reply", "evidence_wrong"]) {
      await db.raw.query(
        `insert into events (workspace_id, type, account_id, stage, actor_kind, payload, source, version, at)
         values ($1, $2, $3, 'seed', 'user', '{}'::jsonb, 'test', 1, now())`,
        [s.ctx.ws, t, s.accountId],
      );
    }
    await expect(
      db.raw.query(`insert into events (workspace_id, type, stage, actor_kind, payload, source, version, at) values ($1, 'made_up', 'seed', 'user', '{}'::jsonb, 'test', 1, now())`, [s.ctx.ws]),
    ).rejects.toThrow();
  });

  it("events is append-only: UPDATE and DELETE are rejected, including a plain person_id null", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT14 "Given an attempt to update or delete an events row as any role Then it is denied ... a plain `UPDATE events SET person_id = null` ... is rejected")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const p = await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane@acme.example" });
    const id = await anEvent(db, s.ctx.ws, p, s.accountId);
    await expect(db.raw.query("update events set payload = '{}'::jsonb where id = $1", [id])).rejects.toThrow();
    await expect(db.raw.query("update events set type = 'skip' where id = $1", [id])).rejects.toThrow();
    await expect(db.raw.query("update events set person_id = null where id = $1", [id])).rejects.toThrow();
    await expect(db.raw.query("delete from events where id = $1", [id])).rejects.toThrow();
    expect(await count(db, "select 1 from events where id = $1 and person_id = $2", [id, p])).toBe(1);
  });

  it("erase_person() nulls only that person's person_id in events; every other field is unchanged", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT14 "Given `erase_person()` Then only that person's person_id becomes null and every other field is unchanged (DATA_MODEL §8)")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const jane = await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane@acme.example" });
    const omar = await personOn(db, s.ctx, s.accountId, { name: "Omar Diaz", email: "omar@acme.example" });
    const e1 = await anEvent(db, s.ctx.ws, jane, s.accountId);
    const e2 = await anEvent(db, s.ctx.ws, omar, s.accountId);
    const before = await db.query<Record<string, unknown>>("select * from events order by id");
    await db.raw.query("select erase_person($1)", [jane]);
    const after = await db.query<Record<string, unknown>>("select * from events order by id");
    expect(after.rows).toHaveLength(before.rows.length);
    for (let i = 0; i < before.rows.length; i++) {
      const b = before.rows[i];
      const a = after.rows[i];
      if (b.id === e1) expect(a).toEqual({ ...b, person_id: null });
      else expect(a).toEqual(b);
    }
    expect(after.rows.find((r) => r.id === e2)?.person_id).toBe(omar);
    // the flag is transaction-local: a plain update afterwards is still rejected
    await expect(db.raw.query("update events set person_id = null where id = $1", [e2])).rejects.toThrow();
  });

  it("people.email_status allows founder_confirmed and the verification columns exist; bad values are refused", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "people.email_status gains `founder_confirmed` ... plus email_verified_via, email_checked_at and email_confirmed_by"; D380)
    db = await openMemoryDb();
    const cols = await columns(db, "people");
    for (const c of ["email_status", "email_verified_via", "email_checked_at", "email_confirmed_by", "region"]) expect(cols).toContain(c);
    const s = await researchedAccount(db, "seed");
    const p = await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane@acme.example" });
    for (const v of ["unverified", "valid", "founder_confirmed", "invalid"] /* D472: invalid last, it is forever (GC-C3, BP-13) */) await db.raw.query("update people set email_status = $2 where id = $1", [p, v]);
    await expect(db.raw.query("update people set email_status = 'risky' where id = $1", [p])).rejects.toThrow();
    for (const v of ["published_source", "gmail_history", "founder"]) await db.raw.query("update people set email_verified_via = $2 where id = $1", [p, v]);
    await expect(db.raw.query("update people set email_verified_via = 'guess' where id = $1", [p])).rejects.toThrow();
  });

  it("proof_items.permission is one of named / logo / anonymized / none", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/DATA_MODEL.md §2 proof_permission; §3b proof_items)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const ok = await db.raw.query<{ id: string }>("insert into proof_items (workspace_id, outcome_metric, permission) values ($1, 'Close in 3 days', 'anonymized') returning id", [s.ctx.ws]);
    expect(ok.rows).toHaveLength(1);
    await expect(db.raw.query("insert into proof_items (workspace_id, outcome_metric, permission) values ($1, 'x', 'public')", [s.ctx.ws])).rejects.toThrow();
  });

  it("a database from before BP-06 upgrades cleanly; existing people keep their email status", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/BUG_PREVENTION.md DB-102 upgrade fixtures; prompts/BP-06 scope "constraints and upgrade fixtures")
    const first = MIGRATIONS.find((m) => /create table (if not exists )?events\b/i.exec(m.sql) !== null);
    expect(first, "BP-06's migration creates events").toBeDefined();
    const client = await rawClient();
    await runMigrations(client, MIGRATIONS.filter((m) => m.version < first!.version));
    const ws = (await client.query<{ id: string }>("insert into workspaces (name) values ('Old') returning id")).rows[0].id;
    const acct = (await client.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, 'old.example', 'Old') returning id", [ws])).rows[0].id;
    await client.query("insert into people (workspace_id, account_id, name, email, email_status) values ($1, $2, 'Old Person', 'old@old.example', 'valid')", [ws, acct]);
    const r = await runMigrations(client, MIGRATIONS);
    expect(r.failed).toBeUndefined();
    expect(r.readOnly).toBe(false);
    const p = await client.query<{ s: string; via: string | null }>("select email_status as s, email_verified_via as via from people");
    expect(p.rows).toEqual([{ s: "valid", via: null }]);
    const e = await client.query<{ n: number }>("select count(*)::int as n from events");
    expect(e.rows[0].n).toBe(0);
  });
});

describe("BP-06 queued -> awaiting_owner guard (DATA_MODEL §4, D169, D380)", () => {
  async function queuedAccount(d: Db, opts: { unknown?: number[] } = {}) {
    const s = await researchedAccount(d, "seed", { unknown: opts.unknown });
    await d.raw.query("update accounts set status = 'watch' where id = $1", [s.accountId]);
    await d.raw.query("update accounts set status = 'queued' where id = $1", [s.accountId]);
    return s;
  }
  async function hypothesis(d: Db, s: { ctx: { ws: string }; accountId: string; claims: Record<number, string> }, whyNow: boolean) {
    await d.raw.query(
      `insert into account_hypotheses (workspace_id, account_id, sentence, why_them_claim, why_now_claim)
       values ($1, $2, 'Acme closes its books by hand', $3, $4)`,
      [s.ctx.ws, s.accountId, s.claims[1], whyNow ? s.claims[7] : null],
    );
  }

  it("rejected without a sourced Why now", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/DATA_MODEL.md §4 "BP-06 (sourced Why them + Why now, emails verified)"; AGENTS §0 rule 8)
    db = await openMemoryDb();
    const s = await queuedAccount(db);
    await hypothesis(db, s, false);
    await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane@acme.example", status: "valid" });
    expect(await reviewGateGaps(db, s.accountId)).toContain("why_now");
    await expect(db.raw.query("update accounts set status = 'awaiting_owner' where id = $1", [s.accountId])).rejects.toThrow();
  });

  it("rejected while a contact's email is unverified; founder_confirmed counts as valid", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "every contact's email valid or founder_confirmed")
    db = await openMemoryDb();
    const s = await queuedAccount(db);
    await hypothesis(db, s, true);
    const p = await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane@acme.example", status: "unverified" });
    expect(await reviewGateGaps(db, s.accountId)).toContain("email");
    await expect(db.raw.query("update accounts set status = 'awaiting_owner' where id = $1", [s.accountId])).rejects.toThrow();
    await db.raw.query("update people set email_status = 'founder_confirmed' where id = $1", [p]);
    const gaps = await reviewGateGaps(db, s.accountId);
    for (const g of ["why_them", "why_now", "email", "stale_criterion"]) expect(gaps).not.toContain(g);
  });

  it("an account with no verified contact at all is not ready (at least 1 verified contact)", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: docs/spec/AGENTS.md §0 rule 8 "at least 1 verified contact")
    db = await openMemoryDb();
    const s = await queuedAccount(db);
    await hypothesis(db, s, true);
    expect(await reviewGateGaps(db, s.accountId)).toContain("email");
    await expect(db.raw.query("update accounts set status = 'awaiting_owner' where id = $1", [s.accountId])).rejects.toThrow();
  });

  it("rejected while an expired criterion has not been re-tiered", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "and no expired criterion left un-re-tiered")
    db = await openMemoryDb();
    const s = await queuedAccount(db);
    await hypothesis(db, s, true);
    await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane@acme.example", status: "valid" });
    // a met criterion's evidence has expired since the last re-tier
    await db.raw.query(
      // (source_date moved back so the expires_at trigger, source_date + freshness_days, lands in the past)
      "update criterion_checks set source_date = now() - interval '800 days' where account_id = $1 and criterion_id = (select criterion_id from criterion_checks where account_id = $1 and state = 'met' limit 1)",
      [s.accountId],
    );
    expect(await reviewGateGaps(db, s.accountId)).toContain("stale_criterion");
    await expect(db.raw.query("update accounts set status = 'awaiting_owner' where id = $1", [s.accountId])).rejects.toThrow();
  });
});
