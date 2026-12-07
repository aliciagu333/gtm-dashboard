// BP-25 tests-first (tests-ahead draft): founder input as evidence (F-S2-14) and the champion
// graph from the founder's own data (F-S2-19, D580, D584), with the BP-23 export and
// erase_person re-test for the new personal-data tables.
//
// Module API these tests fix for the builder:
//   @/lib/imports/founder
//     MAX_IMPORT_ROWS = 50_000
//     parseFounderCsv(text) -> { header: string[], rows: { line, cells: Record<string, string> }[], bad: { row, reason }[] }
//       pure and DOM-free, so the screen runs it in a Web Worker (off the main thread)
//     importFounderEvidence(db, ctx, { kind: "users" | "waitlist" | "wins" | "losses", fileName, text, idempotencyId, nowMs })
//       -> ActionResult<{ importId, imported, bad: { row, reason }[], skippedSuppressed: { row, email }[] }>
//       Row numbers are spreadsheet line numbers (the header is row 1). Each good row lands as a
//       sources row (kind and provenance founder_input); a cell a spreadsheet would run as a formula
//       is stored neutralised; an address that is_suppressed() is skipped and named; no `people`
//       row is ever created (only BP-06's finder, the region gate and Owner approval make a
//       sendable person). More than MAX_IMPORT_ROWS: code "too_many_rows", nothing imported.
//     listFounderEvidence(db, ws, { importId? }) -> { sourceId, source: "founder", kind, label }[]
//   @/lib/research/champions
//     detectChampionMoves(db, ws, { nowMs }) -> new moves { moveId, personName, fromDomain, toDomain, detectedBy, sourceId }[]
//       known champions = people in the founder's users or wins imports; a later import naming the
//       same person at a new company domain is a move (detected_by "import"), or "bounce" when the
//       person's old address hard-bounced (BP-13) before the new-domain sign-up. Re-running adds nothing.
//     detectMovesFromPage(db, { qx, sources }, { ws, sourceId, nowMs }) -> moves (detected_by "page"):
//       a team page or press read through the quarantined extractor naming a known champion at another company
//     confirmMove(db, ctx, { moveId, idempotencyId, nowMs }) -> ActionResult<{ accountId, topPriority }>
//     dismissMove(db, ctx, { moveId, idempotencyId }) -> ActionResult
//       Confirming finds or creates the account for to_domain (one account however many moves);
//       when that account fits the ICP (gate criteria 1–3 met) it sets top_priority_reason =
//       'champion_move' and top_priority_at, which ranks above tier A in Accounts (and Today).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import {
  FORMULA_CELLS,
  GATE_FAILED,
  GATE_MET,
  NOW,
  USERS_HEADER,
  addAccount,
  count,
  csv,
  fakeWeb,
  key,
  seedWorkspace,
} from "../support/research-extras";
import { ERASE, FRESH, T0, namedDrive, readZip, scanForPerson, seedPersonEverywhere } from "../support/data-rights";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { MAX_IMPORT_ROWS, importFounderEvidence, listFounderEvidence, parseFounderCsv } from "@/lib/imports/founder";
import { confirmMove, detectChampionMoves, detectMovesFromPage, dismissMove } from "@/lib/research/champions";
import { createSuppressor } from "@/lib/suppression/suppress";
import { listAccounts } from "@/lib/accounts/list";
import { completeDsr, exportPerson, logDsr } from "@/lib/rights/dsr";
import { exportWorkspace } from "@/lib/rights/export";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const owner = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
const users = (rows: string[][]) => csv([USERS_HEADER, ...rows]);
async function imp(d: Db, ws: string, kind: "users" | "waitlist" | "wins" | "losses", text: string) {
  const r = await importFounderEvidence(d, owner(ws), { kind, fileName: `${kind}.csv`, text, idempotencyId: key(), nowMs: NOW });
  if (!r.ok) throw new Error(`import ${kind}: ${r.message}`);
  return r.data!;
}

describe("BP-25 founder input as evidence (F-S2-14)", () => {
  it("imported rows appear as evidence with source \"founder\", bad rows are reported by row number, and no person is created", async () => {
    // @spec: prompts/BP-25-research-extras.md "Given imported founder rows Then they appear as evidence with source \"founder\", bad rows are reported, suppressed addresses are skipped and named, and no sendable person is created (F-S2-14)"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const people = await count(db, "select 1 from people");
    const text = users([
      ["Dana Lee", "dana@oldco.example", "oldco.example", "Uses us daily"],
      ["Raj Iyer", "not-an-email", "rajco.example", "Pilot"],
      ["Ola Berg", "ola@berg.example", "berg.example", "Power user"],
      ["Too", "few"],
    ]);
    const out = await imp(db, ctx.ws, "users", text);
    expect(out.imported).toBe(2);
    expect(out.bad.map((b: { row: number }) => b.row)).toEqual([3, 5]);
    for (const b of out.bad) expect(b.reason.length).toBeGreaterThan(0);
    const ev = await listFounderEvidence(db, ctx.ws, { importId: out.importId });
    expect(ev).toHaveLength(2);
    for (const e of ev) expect(e).toMatchObject({ source: "founder", kind: "users" });
    expect(await count(db, "select 1 from sources where provenance = 'founder_input' and kind = 'founder_input'")).toBe(2);
    expect(await count(db, "select 1 from people")).toBe(people);
    const fi = await db.query<{ kind: string; file_hash: string }>("select kind, file_hash from founder_imports");
    expect(fi.rows).toHaveLength(1);
    expect(fi.rows[0].kind).toBe("users");
    expect(fi.rows[0].file_hash.length).toBeGreaterThan(0);
    expect(await count(db, "select 1 from audit_log where action like '%import%'")).toBeGreaterThanOrEqual(1);
  });

  it("a waitlist row that is already suppressed is skipped and named", async () => {
    // @spec: prompts/BP-25-research-extras.md "a waitlist row that is already suppressed"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await createSuppressor(db, { drive: namedDrive().transport }).suppress(ctx.ws, { email: "gone@optout.example" }, "unsubscribe_link");
    const out = await imp(db, ctx.ws, "waitlist", users([
      ["Kept Person", "kept@fine.example", "fine.example", "Joined the waitlist"],
      ["Gone Person", " GONE@optout.example ", "optout.example", "Joined the waitlist"],
    ]));
    expect(out.imported).toBe(1);
    expect(out.skippedSuppressed).toEqual([{ row: 3, email: "gone@optout.example" }]);
    expect(await count(db, "select 1 from sources where snapshot_text ilike '%gone@optout%'")).toBe(0);
  });

  it("formula cells are neutralised on the way in, and wins and losses are evidence too", async () => {
    // @spec: prompts/BP-25-research-extras.md "formula-prefixed cells neutralised on the way in (SEC-31 writer in reverse)"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const rows = FORMULA_CELLS.map((f, i) => [`Person ${i}`, `p${i}@formula.example`, "formula.example", f]);
    const out = await imp(db, ctx.ws, "wins", users(rows));
    expect(out.imported).toBe(FORMULA_CELLS.length);
    const texts = (await db.query<{ t: string }>("select snapshot_text as t from sources where provenance = 'founder_input'")).rows.map((r) => r.t);
    const joined = texts.join("\n");
    expect(joined).toContain("HYPERLINK");
    expect(joined).toContain("SUM(1,2)");
    for (const line of joined.split(/\r?\n/)) for (const cell of line.split(/[,|:]\s*/)) expect(cell.search(/^[=+\-@\t\r]/), cell).toBe(-1);
    const ev = await listFounderEvidence(db, ctx.ws, {});
    expect(new Set(ev.map((e: { source: string }) => e.source))).toEqual(new Set(["founder"]));
  });

  it("the parser is pure (no DOM) and a file over 50,000 rows is refused whole", async () => {
    // @spec: prompts/BP-25-research-extras.md "rows capped (50,000) and parsed off the main thread"
    expect(MAX_IMPORT_ROWS).toBe(50_000);
    const p = parseFounderCsv(users([["A", "a@x.example", "x.example", "=1+1"]]));
    expect(p.header).toEqual(USERS_HEADER);
    expect(p.rows).toHaveLength(1);
    expect(p.rows[0].line).toBe(2);
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const big = users(Array.from({ length: 50_001 }, (_, i) => [`N ${i}`, `n${i}@big.example`, "big.example", ""]));
    const r = await importFounderEvidence(db, owner(ctx.ws), { kind: "users", fileName: "big.csv", text: big, idempotencyId: key(), nowMs: NOW });
    expect(r).toMatchObject({ ok: false, code: "too_many_rows" });
    expect(await count(db, "select 1 from sources where provenance = 'founder_input'")).toBe(0);
    expect(await count(db, "select 1 from founder_imports")).toBe(0);
  });

  it(
    "a CSV of 50,000 rows with formula cells imports in full",
    async () => {
      // @spec: prompts/BP-25-research-extras.md "a CSV of 50,000 rows with formula cells"
      db = await openMemoryDb();
      const ctx = await seedWorkspace(db, "seed");
      const rows = Array.from({ length: 50_000 }, (_, i) => [`Bulk ${i}`, `b${i}@bulk.example`, `bulk${i % 500}.example`, i % 10 === 0 ? "=CMD()" : "user"]);
      const out = await imp(db, ctx.ws, "users", users(rows));
      expect(out.imported).toBe(50_000);
      expect(out.bad).toEqual([]);
      expect(await count(db, "select 1 from sources where provenance = 'founder_input' and snapshot_text ~ '(^|[,|:] *)=CMD'")).toBe(0);
    },
    180_000,
  );
});

describe("BP-25 champion graph from own data (F-S2-19, D584)", () => {
  it("a person in the founder's users list who appears in a later list at a new domain is a move that cites the import", async () => {
    // @spec: prompts/BP-25-research-extras.md "the founder's imported customer or user list (a person now at a new company domain)"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await imp(db, ctx.ws, "users", users([["Dana Lee", "dana@oldco.example", "oldco.example", "Champion"]]));
    expect(await detectChampionMoves(db, ctx.ws, { nowMs: NOW })).toEqual([]);
    await imp(db, ctx.ws, "users", users([["Dana Lee", "dana@newco.example", "newco.example", "Signed up again"]]));
    const moves = await detectChampionMoves(db, ctx.ws, { nowMs: NOW });
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ personName: "Dana Lee", fromDomain: "oldco.example", toDomain: "newco.example", detectedBy: "import" });
    const src = await db.query<{ provenance: string }>("select provenance from sources where id = $1", [moves[0].sourceId]);
    expect(src.rows[0].provenance).toBe("founder_input");
    expect(await detectChampionMoves(db, ctx.ws, { nowMs: NOW })).toEqual([]);
    expect(await count(db, "select 1 from champion_moves where status = 'new'")).toBe(1);
  });

  it("a bounce on a known champion followed by a new-domain sign-up is a move detected by bounce", async () => {
    // @spec: prompts/BP-25-research-extras.md "a bounce on a known champion (BP-13 health events) followed by a new-domain sign-up"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await imp(db, ctx.ws, "wins", users([["Sam Roe", "sam@oldco2.example", "oldco2.example", "Won 2025"]]));
    await createSuppressor(db, { drive: namedDrive().transport }).suppress(ctx.ws, { email: "sam@oldco2.example" }, "hard_bounce");
    await imp(db, ctx.ws, "waitlist", users([["Sam Roe", "sam@newco2.example", "newco2.example", "Joined the waitlist"]]));
    const moves = await detectChampionMoves(db, ctx.ws, { nowMs: NOW });
    expect(moves.map((m: { detectedBy: string; toDomain: string }) => [m.detectedBy, m.toDomain])).toEqual([["bounce", "newco2.example"]]);
  });

  it("a team page read through the quarantined extractor naming a known champion is a move citing that page", async () => {
    // @spec: prompts/BP-25-research-extras.md "team pages or press read through the quarantined extractor"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await imp(db, ctx.ws, "users", users([["Jane Park", "jane@oldco3.example", "oldco3.example", "Champion"]]));
    const page = {
      url: "https://newco3.example/team",
      text: "Jane Park, Head of Finance at Newco3, leads the month-end close.",
      publishedAt: null,
      facts: [{ field: "person_name", value: "Jane Park", quote: "Jane Park, Head of Finance at Newco3, leads the month-end close" }],
    };
    const web = fakeWeb(db, ctx.ws, [page, { url: "https://www.linkedin.com/in/jane-park", text: "Jane Park at Newco3", facts: [] }]);
    const stored = await web.client.fetch(page.url);
    if (stored.status !== "stored") throw new Error("fetch");
    expect((await web.client.fetch("https://www.linkedin.com/in/jane-park")).status).toBe("refused");
    const moves = await detectMovesFromPage(db, { qx: web.qx, sources: web.sources }, { ws: ctx.ws, sourceId: stored.sourceId, nowMs: NOW });
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ personName: "Jane Park", fromDomain: "oldco3.example", toDomain: "newco3.example", detectedBy: "page", sourceId: stored.sourceId });
    expect(web.calls.some((c) => c.startsWith("qx:https://newco3.example/team"))).toBe(true);
  });

  it("every detected move cites a non-LinkedIn source", async () => {
    // @spec: docs/design/FEATURES.md "Every detected move cites a non-LinkedIn source"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await imp(db, ctx.ws, "users", users([["Dana Lee", "dana@oldco.example", "oldco.example", "Champion"], ["Lee Wu", "lee@oldco.example", "oldco.example", "Champion"]]));
    await imp(db, ctx.ws, "users", users([["Dana Lee", "dana@newco.example", "newco.example", ""], ["Lee Wu", "lee@newco.example", "newco.example", ""]]));
    await detectChampionMoves(db, ctx.ws, { nowMs: NOW });
    const rows = await db.query<{ host: string | null; url: string | null }>(
      "select s.host, s.url from champion_moves m left join sources s on s.id = m.source_id",
    );
    expect(rows.rows).toHaveLength(2);
    for (const r of rows.rows) {
      expect(r.url).not.toBeNull();
      expect(`${r.host} ${r.url}`).not.toMatch(/linkedin\.com|lnkd\.in/i);
    }
  });

  it("two champions moving to the same company make one account with two move rows", async () => {
    // @spec: prompts/BP-25-research-extras.md "Two champions moving to the same company make one account with two move rows"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await imp(db, ctx.ws, "users", users([["Dana Lee", "dana@oldco.example", "oldco.example", ""], ["Lee Wu", "lee@otherco.example", "otherco.example", ""]]));
    await imp(db, ctx.ws, "users", users([["Dana Lee", "dana@newco.example", "newco.example", ""], ["Lee Wu", "lee@newco.example", "newco.example", ""]]));
    const moves = await detectChampionMoves(db, ctx.ws, { nowMs: NOW });
    expect(moves).toHaveLength(2);
    const ids = new Set<string>();
    for (const m of moves) {
      const r = await confirmMove(db, owner(ctx.ws), { moveId: m.moveId, idempotencyId: key(), nowMs: NOW });
      expect(r.ok).toBe(true);
      if (r.ok) ids.add(r.data!.accountId);
    }
    expect(ids.size).toBe(1);
    expect(await count(db, "select 1 from accounts where domain_norm = 'newco.example'")).toBe(1);
    expect(await count(db, "select 1 from champion_moves where to_domain = 'newco.example' and status = 'confirmed'")).toBe(2);
  });

  it("a confirmed move into an ICP-fit company makes it top priority, ranked above tier A; a non-fit company is not", async () => {
    // @spec: prompts/BP-25-research-extras.md "a confirmed move into an account that fits the ICP sets `top_priority_reason = champion_move`, which sorts above tier A in Accounts and Today"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const tierA = await addAccount(db, ctx, { domain: "tier-a.example", name: "Tier A Co", checks: Array(10).fill("met"), tier: "A" });
    const fit = await addAccount(db, ctx, { domain: "fitco.example", name: "Fit Co", checks: [...GATE_MET], tier: "C" });
    const unfit = await addAccount(db, ctx, { domain: "unfit.example", name: "Unfit Co", checks: [...GATE_FAILED], tier: "C" });
    for (const [a, b] of [["fitco.example", "Ann Fit"], ["unfit.example", "Ben Unfit"]]) {
      await imp(db, ctx.ws, "users", users([[b, `${b.split(" ")[0].toLowerCase()}@was-${a}`, `was-${a}`, ""]]));
      await imp(db, ctx.ws, "users", users([[b, `${b.split(" ")[0].toLowerCase()}@${a}`, a, ""]]));
    }
    const moves = await detectChampionMoves(db, ctx.ws, { nowMs: NOW });
    const byTo = Object.fromEntries(moves.map((m: { toDomain: string; moveId: string }) => [m.toDomain, m.moveId]));
    const audits = await count(db, "select 1 from audit_log");
    const f = await confirmMove(db, owner(ctx.ws), { moveId: byTo["fitco.example"], idempotencyId: key(), nowMs: NOW });
    expect(f).toMatchObject({ ok: true, data: { accountId: fit, topPriority: true } });
    const u = await confirmMove(db, owner(ctx.ws), { moveId: byTo["unfit.example"], idempotencyId: key(), nowMs: NOW });
    expect(u).toMatchObject({ ok: true, data: { accountId: unfit, topPriority: false } });
    expect(await count(db, "select 1 from audit_log")).toBe(audits + 2);
    const pr = await db.query<{ id: string; reason: string | null; at: string | null }>("select id, top_priority_reason as reason, top_priority_at::text as at from accounts where id = any($1)", [[fit, unfit]]);
    const by = Object.fromEntries(pr.rows.map((r) => [r.id, r]));
    expect(by[fit].reason).toBe("champion_move");
    expect(by[fit].at).not.toBeNull();
    expect(by[unfit].reason).toBeNull();
    const order = (await listAccounts(db, ctx.ws)).rows.map((r: { accountId: string }) => r.accountId);
    expect(order.indexOf(fit)).toBeLessThan(order.indexOf(tierA));
  });

  it("Dismiss closes a move and changes no account", async () => {
    // @spec: prompts/BP-25-research-extras.md "the founder confirms or dismisses it (CHAMP.review)"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await imp(db, ctx.ws, "users", users([["Dana Lee", "dana@oldco.example", "oldco.example", ""]]));
    await imp(db, ctx.ws, "users", users([["Dana Lee", "dana@newco.example", "newco.example", ""]]));
    const [m] = await detectChampionMoves(db, ctx.ws, { nowMs: NOW });
    const accounts = await count(db, "select 1 from accounts");
    expect((await dismissMove(db, owner(ctx.ws), { moveId: m.moveId, idempotencyId: key() })).ok).toBe(true);
    expect(await count(db, "select 1 from champion_moves where status = 'dismissed'")).toBe(1);
    expect(await count(db, "select 1 from accounts")).toBe(accounts);
    expect((await confirmMove(db, owner(ctx.ws), { moveId: m.moveId, idempotencyId: key(), nowMs: NOW })).ok).toBe(false);
  });
});

describe("BP-25 personal data in export and erase_person (BP-23 re-test, D580)", () => {
  async function rig() {
    db = await openMemoryDb();
    const p = await seedPersonEverywhere(db);
    await imp(db, p.ws, "users", users([[ERASE.name, ERASE.email, ERASE.domain, ERASE.marker]]));
    await imp(db, p.ws, "users", users([[ERASE.name, "mirela@newhome.example", "newhome.example", ""]]));
    const moves = await detectChampionMoves(db, p.ws, { nowMs: NOW });
    expect(moves.map((m: { personName: string }) => m.personName)).toEqual([ERASE.name]);
    return p;
  }

  it("the workspace export holds champion_moves and founder_imports", async () => {
    // @spec: prompts/BP-25-research-extras.md "Given the erase_person and export paths Then they cover champion_moves and founder_imports rows (BP-23 re-test)"
    const p = await rig();
    const r = await exportWorkspace(db!, { ws: p.ws, signIn: FRESH, mode: "blob" });
    if (!r.ok) throw new Error(r.code);
    expect(r.files).toEqual(expect.arrayContaining(["champion_moves.csv", "founder_imports.csv"]));
    const files = readZip(new Uint8Array(await r.blob.arrayBuffer()));
    expect(files.get("champion_moves.csv")).toContain("newhome.example");
  });

  it("a person's export includes their champion moves and founder rows", async () => {
    // @spec: docs/DECISIONS.md "Imported users, waitlist and champions are personal data, so they join export and erase_person (BP-23)"
    const p = await rig();
    const r = await exportPerson(db!, { ws: p.ws, personId: p.personId, signIn: FRESH });
    if (!r.ok) throw new Error(r.code);
    const all = [...readZip(r.bytes).values()].join("\n");
    expect(all).toContain("newhome.example");
    expect(all).toContain(ERASE.marker);
  });

  it("erasing the person removes them from champion_moves and the founder imports too", async () => {
    // @spec: docs/spec/DATA_MODEL.md "Rows land as sources with provenance founder_input; personal data covered by export and erase_person"
    const p = await rig();
    const drive = namedDrive();
    const keep = memoryBackend();
    const backup = { takeAndVerify: async () => ({ verified: true, fileId: drive.put("backup-fresh.gtmb", "fresh dump") }) };
    const logged = await logDsr(db!, owner(p.ws), { personId: p.personId, type: "delete", idempotencyId: key(), nowMs: T0 });
    if (!logged.ok) throw new Error(logged.message);
    const done = await completeDsr(db!, owner(p.ws), {
      requestId: (logged.data as { id: string }).id,
      signIn: FRESH,
      drive: drive.transport,
      keep,
      backup,
      idempotencyId: key(),
      nowMs: T0 + 86_400_000,
    });
    expect(done.ok).toBe(true);
    expect(await scanForPerson(db!)).toEqual([]);
    expect(await count(db!, "select 1 from champion_moves where person_name = $1", [ERASE.name])).toBe(0);
  });
});
