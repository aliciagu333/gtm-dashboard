// BP-11 tests-first (tests-ahead draft, D441): the opt_out_events and sending_domains tables
// (D440), the people columns the region gate reads (confirmed or added, D440), the send mode
// and the region source, with constraints. Each constraint test first writes a VALID row, so it
// cannot pass today merely because the table or column is missing (BUILD_LESSONS, BP-04b).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedOutreach, wsOf } from "../support/outreach";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function columns(d: Db, table: string): Promise<string[]> {
  const r = await d.query<{ c: string }>("select column_name as c from information_schema.columns where table_name = $1", [table]);
  return r.rows.map((x) => x.c);
}

async function columnType(d: Db, table: string, column: string): Promise<string | undefined> {
  const r = await d.query<{ t: string }>("select data_type as t from information_schema.columns where table_name = $1 and column_name = $2", [table, column]);
  return r.rows[0]?.t;
}

describe("BP-11 migrations (DATA_MODEL §3c, §3d; D440)", () => {
  it("creates opt_out_events with the DATA_MODEL §3d columns, instants as timestamptz", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Migrations (with upgrade fixtures): `opt_out_events`"
    db = await openMemoryDb();
    expect(await columns(db, "opt_out_events")).toEqual(
      expect.arrayContaining(["id", "workspace_id", "person_id", "source", "received_at", "confirm_due_at", "confirmed_at", "leftover_found"]),
    );
    for (const c of ["received_at", "confirm_due_at", "confirmed_at"]) {
      expect({ c, t: await columnType(db, "opt_out_events", c) }).toEqual({ c, t: "timestamp with time zone" });
    }
  });

  it("an opt-out event's confirmation is due 48 h after it was received", async () => {
    // @spec: docs/spec/DATA_MODEL.md "confirm_due_at (+48h)"
    db = await openMemoryDb();
    const o = await seedOutreach(db);
    await db.raw.query("insert into opt_out_events (workspace_id, person_id, source, received_at) values ($1, $2, 'reply', '2026-12-07T17:00:00Z')", [
      o.ws,
      o.people[0].id,
    ]);
    const r = await db.query<{ h: number }>("select extract(epoch from (confirm_due_at - received_at)) / 3600 as h from opt_out_events");
    expect(Number(r.rows[0].h)).toBe(48);
  });

  it("creates sending_domains with a verdict and a plain reason per record, the DKIM selector and signing time", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "`sending_domains` (domain, spf, dkim, dmarc verdicts with plain reason, dkim_selector, signing_confirmed_at, checked_at; D440)"
    db = await openMemoryDb();
    expect(await columns(db, "sending_domains")).toEqual(
      expect.arrayContaining([
        "id",
        "domain",
        "spf",
        "dkim",
        "dmarc",
        "spf_reason",
        "dkim_reason",
        "dmarc_reason",
        "dkim_selector",
        "signing_confirmed_at",
        "checked_at",
      ]),
    );
    expect(await columnType(db, "sending_domains", "checked_at")).toBe("timestamp with time zone");
  });

  it("sending_domains is global (one row per domain, lower-case) and verdicts are a closed set", async () => {
    // @spec: docs/spec/DATA_MODEL.md "sending_domains (global)"
    db = await openMemoryDb();
    await db.raw.query("insert into sending_domains (domain, spf, dkim, dmarc) values ('acme.example', 'pass', 'unknown', 'warn')");
    await expect(db.raw.query("insert into sending_domains (domain, spf, dkim, dmarc) values ('ACME.example', 'pass', 'pass', 'pass')")).rejects.toThrow();
    await expect(db.raw.query("insert into sending_domains (domain, spf, dkim, dmarc) values ('other.example', 'ok', 'pass', 'pass')")).rejects.toThrow();
  });

  it("people carry region (DATA_MODEL enum), its source, uk_sole_trader and casl_proof_claim_id", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "confirm `people` has region, uk_sole_trader, casl_proof_claim_id"
    db = await openMemoryDb();
    expect(await columns(db, "people")).toEqual(expect.arrayContaining(["region", "region_source", "uk_sole_trader", "casl_proof_claim_id"]));
    const o = await seedOutreach(db);
    await db.raw.query("update people set region = 'ca', region_source = 'owner' where id = $1", [o.people[0].id]);
    await expect(db.raw.query("update people set region = 'mars' where id = $1", [o.people[0].id])).rejects.toThrow();
    await expect(db.raw.query("update people set region_source = 'ai_guess' where id = $1", [o.people[0].id])).rejects.toThrow();
  });

  it("a new person's region is unknown until a sourced fact or the founder sets it (never guessed, D108)", async () => {
    // @spec: docs/spec/GUARDRAILS_CODE.md
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const o = await seedOutreach(db);
    await db.raw.query("insert into people (workspace_id, account_id, name, email) values ($1, $2, 'Sam Lee', 'sam@example.com')", [ws, o.accountId]);
    const r = await db.query<{ region: string; src: string | null }>("select region, region_source as src from people where email = 'sam@example.com'");
    expect(r.rows[0]).toEqual({ region: "unknown", src: null });
  });

  it("workspaces record the chosen send mode (gmail or manual), unset until the inbox step", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Inbox step: \"Connect Gmail\" (BP-03e consent) or \"Copy and send yourself\""
    db = await openMemoryDb();
    const ws = await wsOf(db);
    expect((await db.query<{ m: string | null }>("select send_mode as m from workspaces where id = $1", [ws])).rows[0].m).toBeNull();
    await db.raw.query("update workspaces set send_mode = 'manual' where id = $1", [ws]);
    await expect(db.raw.query("update workspaces set send_mode = 'carrier_pigeon' where id = $1", [ws])).rejects.toThrow();
  });

  it("replies accept source = manual (the \"They replied\" paste)", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "\"They replied\" stores a manual reply"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await db.raw.query(
      `insert into replies (workspace_id, gmail_message_id, thread_id, from_address, received_at, source)
       values ($1, 'manual:1', 'manual:1', 'dana@example.com', now(), 'manual')`,
      [ws],
    );
    expect((await db.query<{ n: number }>("select count(*)::int as n from replies where source = 'manual'")).rows[0].n).toBe(1);
    // The BP-11 columns exist on a fresh database (an upgrade from BP-03e keeps every reply).
    expect(await columns(db, "opt_out_events")).toContain("person_id");
  });
});
