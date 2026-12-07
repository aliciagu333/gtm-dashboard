// BP-05a tests-first (tests-ahead draft): dedupe (F-S2-13, AI-42), the recontact rule
// (GC-C5), hashes with the per-founder pepper (D169), and the BP-05a migrations.
//
// Module API these tests fix:
//   @/lib/research/accounts   upsertAccount, normalizeDomain(input) -> registrable domain,
//                             addPerson(db, ctx, { accountId, name, email?, linkedinUrl?, linkedinOrigin?, idempotencyId })
//                               -> ActionResult<{ personId, created, questionId: string | null }>
//                             answerDedupe(db, ctx, { questionId, same, idempotencyId })
//   @/lib/research/recontact  recontactAllowed({ endedAtMs, triggerAtMs, suppressed }) -> { ok, reason }
//   @/lib/suppression/hash    emailHash(db, email), domainHash(db, domain)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, rawClient, snapshot, reopen, type Db } from "../support/db";
import { DAY, NOW, count, idem, withStage } from "../support/research-engine";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { runMigrations } from "../../src/lib/db/migrate";
import { expireQuestions } from "@/lib/jobs/questions";
import { upsertAccount, normalizeDomain, addPerson, answerDedupe } from "@/lib/research/accounts";
import { recontactAllowed } from "@/lib/research/recontact";
import { emailHash, domainHash } from "@/lib/suppression/hash";

let db: Db | null = null;
let db2: Db | null = null;
afterEach(async () => {
  await db?.close();
  await db2?.close();
  db = null;
  db2 = null;
});

const accountId = (r: Awaited<ReturnType<typeof upsertAccount>>) => {
  if (!r.ok || !r.data) throw new Error("account refused");
  return r.data.accountId;
};

describe("BP-05a dedupe (acceptance 9 and 13, F-S2-13, AI-42)", () => {
  it("the same normalized domain is one account, however it is written", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Given the same normalized domain Then they are one account"
    expect(normalizeDomain("HTTPS://www.Acme.example/about?x=1")).toBe("acme.example");
    expect(normalizeDomain("acme.example.")).toBe("acme.example");
    expect(normalizeDomain("app.acme.co.uk")).toBe("acme.co.uk");
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = accountId(await upsertAccount(db, ctx, { domain: "https://www.acme.example/", name: "Acme", idempotencyId: idem("a") }));
    const b = await upsertAccount(db, ctx, { domain: "ACME.example", name: "Acme Inc", idempotencyId: idem("a") });
    expect(accountId(b)).toBe(a);
    expect(b.ok && b.data?.created).toBe(false);
    expect(await count(db, "select 1 from accounts")).toBe(1);
  });

  it("two companies with the same name and different domains stay separate, and a 'Same company?' question is asked", async () => {
    // @spec: prompts/BP-05a-research-engine.md "fuzzy matches go to a human question"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = accountId(await upsertAccount(db, ctx, { domain: "delta-robotics.example", name: "Delta", idempotencyId: idem("a") }));
    const r = await upsertAccount(db, ctx, { domain: "delta.example", name: "Delta", idempotencyId: idem("a") });
    expect(accountId(r)).not.toBe(a);
    expect(await count(db, "select 1 from accounts")).toBe(2);
    expect(await count(db, "select 1 from agent_questions where status = 'open' and question ilike '%same company%'")).toBe(1);
  });

  it("'No' to 'Same company?' keeps them apart; an expired question keeps them apart (safe default)", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Merge or keep apart; audit row | Expired: safe default keeps apart"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    await upsertAccount(db, ctx, { domain: "delta-robotics.example", name: "Delta", idempotencyId: idem("a") });
    await upsertAccount(db, ctx, { domain: "delta.example", name: "Delta", idempotencyId: idem("a") });
    const q = (await db.query<{ id: string }>("select id from agent_questions order by created_at desc limit 1")).rows[0].id;
    const audit0 = await count(db, "select 1 from audit_log");
    expect((await answerDedupe(db, ctx, { questionId: q, same: false, idempotencyId: idem("q") })).ok).toBe(true);
    expect(await count(db, "select 1 from accounts")).toBe(2);
    expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);

    await upsertAccount(db, ctx, { domain: "omega-labs.example", name: "Omega", idempotencyId: idem("a") });
    await upsertAccount(db, ctx, { domain: "omega.example", name: "Omega", idempotencyId: idem("a") });
    await expireQuestions(db, NOW + 365 * DAY);
    expect(await count(db, "select 1 from accounts where name ilike 'omega%'")).toBe(2);
  });

  it("two records for the same person (same email, any case or spacing) are one person (acceptance 13)", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Given two records for the same person (same email) When both are added to segments Then"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = accountId(await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") }));
    const p1 = await addPerson(db, ctx, { accountId: a, name: "Bob Ray", email: "Bob@Acme.example ", idempotencyId: idem("p") });
    const p2 = await addPerson(db, ctx, { accountId: a, name: "Robert Ray", email: "bob@acme.example", idempotencyId: idem("p") });
    expect(p1.ok && p2.ok).toBe(true);
    if (p1.ok && p2.ok) expect(p2.data?.personId).toBe(p1.data?.personId);
    expect(await count(db, "select 1 from people")).toBe(1);
    expect((await db.query<{ e: string }>("select email as e from people")).rows[0].e).toBe("bob@acme.example");
  });

  it("two people with the same name at different companies stay separate, with no question", async () => {
    // @spec: prompts/BP-05a-research-engine.md "two people with the same name at different companies Then they stay separate"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = accountId(await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") }));
    const b = accountId(await upsertAccount(db, ctx, { domain: "beta.example", name: "Beta", idempotencyId: idem("a") }));
    const q0 = await count(db, "select 1 from agent_questions");
    await addPerson(db, ctx, { accountId: a, name: "Jane Doe", idempotencyId: idem("p") });
    await addPerson(db, ctx, { accountId: b, name: "Jane Doe", idempotencyId: idem("p") });
    expect(await count(db, "select 1 from people")).toBe(2);
    expect(await count(db, "select 1 from agent_questions")).toBe(q0);
  });

  it("the same name at the same company with no email is a 'Same person?' question, never an automatic merge; Yes merges", async () => {
    // @spec: prompts/BP-05a-research-engine.md "name match as a question, never an automatic merge"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = accountId(await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") }));
    await addPerson(db, ctx, { accountId: a, name: "Jane Doe", idempotencyId: idem("p") });
    const second = await addPerson(db, ctx, { accountId: a, name: "jane doe", idempotencyId: idem("p") });
    expect(second.ok && second.data?.questionId).toBeTruthy();
    expect(await count(db, "select 1 from people")).toBe(2);
    const q = second.ok && second.data ? second.data.questionId! : "";
    expect((await answerDedupe(db, ctx, { questionId: q, same: true, idempotencyId: idem("q") })).ok).toBe(true);
    expect(await count(db, "select 1 from people")).toBe(1);
  });

  it("a LinkedIn URL dedupes only when the founder entered it; any other origin is refused", async () => {
    // @spec: prompts/BP-05a-research-engine.md "LinkedIn URL (founder-entered only)"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = accountId(await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") }));
    const url = "https://www.linkedin.com/in/jane-doe-123";
    const p1 = await addPerson(db, ctx, { accountId: a, name: "Jane Doe", linkedinUrl: url, linkedinOrigin: "founder_entered", idempotencyId: idem("p") });
    const p2 = await addPerson(db, ctx, { accountId: a, name: "J. Doe", linkedinUrl: url, linkedinOrigin: "founder_entered", idempotencyId: idem("p") });
    if (p1.ok && p2.ok) expect(p2.data?.personId).toBe(p1.data?.personId);
    await expect(db.raw.query("update people set linkedin_url_origin = 'scraped'")).rejects.toThrow();
  });
});

describe("BP-05a recontact rule (acceptance 8, GC-C5)", () => {
  const ended = NOW - 100 * DAY;
  it("a sequence that ended 30 days ago is rejected", () => {
    // @spec: prompts/BP-05a-research-engine.md "Given a sequence that ended 30 days ago When the account is re-queued Then it is"
    expect(recontactAllowed({ endedAtMs: NOW - 30 * DAY, triggerAtMs: NOW - DAY, suppressed: false, nowMs: NOW }).ok).toBe(false);
  });
  it("a new verified trigger 95 days after the end returns it to watch", () => {
    // @spec: prompts/BP-05a-research-engine.md "Given a sequence that ended 30 days ago When the account is re-queued Then it is"
    expect(recontactAllowed({ endedAtMs: ended, triggerAtMs: ended + 95 * DAY, suppressed: false, nowMs: NOW }).ok).toBe(true);
  });
  it("a trigger only 80 days after the end is not enough, however old the end is", () => {
    // @spec: docs/spec/DATA_MODEL.md "new dated trigger ≥90 days later"
    expect(recontactAllowed({ endedAtMs: ended, triggerAtMs: ended + 80 * DAY, suppressed: false, nowMs: NOW }).ok).toBe(false);
  });
  it("no trigger at all: never", () => {
    // @spec: prompts/BP-05a-research-engine.md "returns to watch only with a new verified trigger at least 90 days later"
    expect(recontactAllowed({ endedAtMs: ended, triggerAtMs: null, suppressed: false, nowMs: NOW }).ok).toBe(false);
  });
  it("a suppressed person: never, even with a fresh trigger", () => {
    // @spec: prompts/BP-05a-research-engine.md "Given the person is suppressed Then never"
    const r = recontactAllowed({ endedAtMs: ended, triggerAtMs: ended + 95 * DAY, suppressed: true, nowMs: NOW });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/suppress|opted out/i);
  });
});

describe("BP-05a hashes with a per-founder pepper (D169)", () => {
  it("email and domain hashes normalize case and spacing, and survive a backup and restore", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Hashes (D169)"
    db = await openMemoryDb();
    const h1 = await emailHash(db, " Bob@Acme.example ");
    expect(await emailHash(db, "bob@acme.example")).toBe(h1);
    expect(await domainHash(db, "ACME.example")).toBe(await domainHash(db, "acme.example"));
    expect(h1).toMatch(/^[0-9a-f]{64}$/);
    db2 = await reopen(await snapshot(db));
    expect(await emailHash(db2, "bob@acme.example")).toBe(h1);
  });

  it("two founders' databases hash the same address differently (random pepper)", async () => {
    // @spec: docs/spec/DATA_MODEL.md "a per-founder random pepper created once"
    db = await openMemoryDb();
    const h1 = await emailHash(db, "bob@acme.example");
    await db.close();
    db = null;
    db2 = await openMemoryDb();
    expect(await emailHash(db2, "bob@acme.example")).not.toBe(h1);
  });
});

describe("BP-05a migrations and upgrade fixture (DB-102)", () => {
  it("creates the research tables, the account_fit view and links BP-03e's sends and replies to people and accounts", async () => {
    // @spec: prompts/BP-05a-research-engine.md "link BP-03e's `sends` and `replies` to people and accounts"
    db = await openMemoryDb();
    const tables = await db.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = 'public'");
    const names = tables.rows.map((r) => r.t);
    for (const t of ["segments", "step0_inputs", "accounts", "account_status_history", "criterion_checks", "workspace_dnc", "people", "suppression_global", "account_fit"]) {
      expect({ t, exists: names.includes(t) }).toEqual({ t, exists: true });
    }
    for (const [t, c] of [["sends", "person_id"], ["sends", "account_id"], ["replies", "person_id"], ["replies", "account_id"]]) {
      const r = await db.query<{ n: number }>("select count(*)::int as n from information_schema.columns where table_name = $1 and column_name = $2", [t, c]);
      expect({ t, c, n: r.rows[0].n }).toEqual({ t, c, n: 1 });
    }
    const sup = await db.query<{ n: number }>("select count(*)::int as n from information_schema.columns where table_name = 'suppression_global' and column_name = 'workspace_id'");
    expect(sup.rows[0].n).toBe(0); // per founder, no workspace_id (DATA_MODEL §3d)
  });

  it("a database from before BP-05a upgrades cleanly with nothing invented for existing rows", async () => {
    // @spec: prompts/BP-05a-research-engine.md "(constraints, upgrade fixtures, backfills per DB-102)"
    const first = MIGRATIONS.find((m) => m.sql.search(/create table (if not exists )?accounts\b/i) >= 0);
    expect(first, "BP-05a's migration creates accounts").toBeDefined();
    const client = await rawClient();
    await runMigrations(client, MIGRATIONS.filter((m) => m.version < first!.version));
    await client.query("insert into workspaces (name) values ('Old workspace')");
    const r = await runMigrations(client, MIGRATIONS);
    expect(r.failed).toBeUndefined();
    expect(r.readOnly).toBe(false);
    const n = await client.query<{ n: number }>("select count(*)::int as n from accounts");
    expect(n.rows[0].n).toBe(0);
  });
});
