// BP-25 tests-first (tests-ahead draft): migrations (D580) and their constraints. The upgrade
// rule for the disconfirming field (D583) is in bp-25-group-disconfirm.test.ts.
//
// Tables and columns these tests fix for the builder (DATA_MODEL §3b, already updated by the
// pre-flight):
//   account_follows (workspace_id, account_id, timing 'now' | 'digest', created_at; unique per account)
//   champion_moves  (workspace_id, person_name, from_domain, to_domain, account_id null, source_id not null,
//                    detected_by 'import' | 'bounce' | 'page', status 'new' | 'confirmed' | 'dismissed')
//   source_limits   (workspace_id, host, per_minute, per_day; unique per host; a value above the
//                    published maximum is refused by the database)
//   founder_imports (workspace_id, kind 'users' | 'waitlist' | 'wins' | 'losses', file_hash, rows_total,
//                    rows_imported, rows_bad, rows_suppressed, imported_at)
//   accounts.snooze_signal bool default false, accounts.top_priority_reason null | 'champion_move' |
//   'referral', accounts.top_priority_at; account_hypotheses.against_none_found bool default false,
//   account_hypotheses.against_none_note text.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { CH_HOST, EDGAR_HOST, addAccount, count, insertSource, stageAccount, wsId } from "../support/research-extras";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const cols = async (d: Db, table: string) =>
  (await d.query<{ c: string; t: string; dflt: string | null }>(
    "select column_name as c, data_type as t, column_default as dflt from information_schema.columns where table_name = $1",
    [table],
  )).rows;

describe("BP-25 migrations: new tables and columns (D580)", () => {
  it("creates account_follows, champion_moves, source_limits and founder_imports", async () => {
    // @spec: prompts/BP-25-research-extras.md "Migrations (D580; none of these exist in DATA_MODEL §3b or an earlier prompt)"
    db = await openMemoryDb();
    const want: Record<string, string[]> = {
      account_follows: ["workspace_id", "account_id", "timing", "created_at"],
      champion_moves: ["workspace_id", "person_name", "from_domain", "to_domain", "source_id", "detected_by", "status"],
      source_limits: ["workspace_id", "host", "per_minute", "per_day"],
      founder_imports: ["workspace_id", "kind", "file_hash", "imported_at"],
    };
    for (const [table, names] of Object.entries(want)) {
      const have = (await cols(db, table)).map((r) => r.c);
      for (const n of names) expect(have, `${table}.${n}`).toContain(n);
    }
  });

  it("adds the snooze, top-priority and none-found columns with safe defaults", async () => {
    // @spec: docs/spec/DATA_MODEL.md "snooze_signal (bool, D582), top_priority_reason (champion_move / referral, D580) + top_priority_at"
    db = await openMemoryDb();
    const acc = await cols(db, "accounts");
    const byName = Object.fromEntries(acc.map((r) => [r.c, r]));
    for (const c of ["snoozed_until", "snooze_signal", "top_priority_reason", "top_priority_at"]) expect(byName[c], c).toBeDefined();
    expect(byName.snooze_signal.t).toBe("boolean");
    expect(String(byName.snooze_signal.dflt)).toMatch(/false/);
    const hyp = Object.fromEntries((await cols(db, "account_hypotheses")).map((r) => [r.c, r]));
    expect(hyp.against_none_found?.t).toBe("boolean");
    expect(String(hyp.against_none_found?.dflt)).toMatch(/false/);
    expect(hyp.against_none_note).toBeDefined();
  });
});

describe("BP-25 constraints", () => {
  it("one follow per account, and timing is now or digest", async () => {
    // @spec: prompts/BP-25-research-extras.md "`account_follows` (account_id, timing now/digest, created_at; unique per account)"
    db = await openMemoryDb();
    const { ctx, accountId } = await stageAccount(db, "seed", "follow.example");
    await db.raw.query("insert into account_follows (workspace_id, account_id, timing) values ($1, $2, 'now')", [ctx.ws, accountId]);
    await expect(db.raw.query("insert into account_follows (workspace_id, account_id, timing) values ($1, $2, 'digest')", [ctx.ws, accountId])).rejects.toThrow();
    const second = await addAccount(db, ctx, { domain: "follow-two.example" });
    await expect(db.raw.query("insert into account_follows (workspace_id, account_id, timing) values ($1, $2, 'weekly')", [ctx.ws, second])).rejects.toThrow();
    expect(await count(db, "select 1 from account_follows")).toBe(1);
  });

  it("a champion move needs a source, a known detector and a known status; a LinkedIn source cannot exist", async () => {
    // @spec: docs/spec/DATA_MODEL.md "C: source_id not null. Personal data: in export and erase_person"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const src = await insertSource(db, ws, { url: "https://newco.example/team", kind: "web_page" });
    const ins = (sourceId: string | null, detectedBy = "page", status = "new") =>
      db!.raw.query(
        `insert into champion_moves (workspace_id, person_name, from_domain, to_domain, source_id, detected_by, status)
         values ($1, 'Dana Lee', 'oldco.example', 'newco.example', $2, $3, $4)`,
        [ws, sourceId, detectedBy, status],
      );
    await ins(src);
    await expect(ins(null)).rejects.toThrow();
    await expect(ins(src, "linkedin")).rejects.toThrow();
    await expect(ins(src, "page", "maybe")).rejects.toThrow();
    // sources already refuse LinkedIn (BP-03b), so no move can cite one
    await expect(insertSource(db, ws, { url: "https://www.linkedin.com/in/dana-lee", host: "linkedin.com" })).rejects.toThrow();
    expect(await count(db, "select 1 from champion_moves")).toBe(1);
  });

  it("a source limit above the published maximum is refused by the database", async () => {
    // @spec: docs/spec/DATA_MODEL.md "C: value ≤ published maximum"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const put = (host: string, perMinute: number) =>
      db!.raw.query("insert into source_limits (workspace_id, host, per_minute) values ($1, $2, $3) on conflict (workspace_id, host) do update set per_minute = excluded.per_minute", [ws, host, perMinute]);
    // Companies House 600 per 5 minutes = 120 a minute; EDGAR 10 a second = 600 a minute (ROADMAP).
    await put(CH_HOST, 120);
    await put(EDGAR_HOST, 600);
    await expect(put(CH_HOST, 121)).rejects.toThrow();
    await expect(put(EDGAR_HOST, 601)).rejects.toThrow();
    await expect(put(EDGAR_HOST, 0)).rejects.toThrow();
    const rows = await db.query<{ host: string; per_minute: number }>("select host, per_minute from source_limits order by host");
    expect(rows.rows.map((r) => [r.host, Number(r.per_minute)])).toEqual([
      [CH_HOST, 120],
      [EDGAR_HOST, 600],
    ]);
  });

  it("founder imports are users, waitlist, wins or losses", async () => {
    // @spec: prompts/BP-25-research-extras.md "`founder_imports` (kind users/waitlist/wins/losses, file hash, row counts, imported_at)"
    db = await openMemoryDb();
    const ws = await wsId(db);
    for (const kind of ["users", "waitlist", "wins", "losses"]) {
      await db.raw.query("insert into founder_imports (workspace_id, kind, file_hash) values ($1, $2, $3)", [ws, kind, `h-${kind}`]);
    }
    await expect(db.raw.query("insert into founder_imports (workspace_id, kind, file_hash) values ($1, 'crm', 'h-crm')", [ws])).rejects.toThrow();
    expect(await count(db, "select 1 from founder_imports")).toBe(4);
  });

  it("top_priority_reason is null, champion_move or referral", async () => {
    // @spec: prompts/BP-25-research-extras.md "`accounts.top_priority_reason` (null / champion_move / referral, set here and reused by BP-26)"
    db = await openMemoryDb();
    const { accountId } = await stageAccount(db, "series_a_plus", "prio.example");
    for (const v of ["champion_move", "referral", null]) {
      await db.raw.query("update accounts set top_priority_reason = $2 where id = $1", [accountId, v]);
    }
    await expect(db.raw.query("update accounts set top_priority_reason = 'vip' where id = $1", [accountId])).rejects.toThrow();
  });
});
