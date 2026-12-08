// Split from bp-25-evidence-champions.test.ts (tests-first c8d7b26) because it needs BP-23's export and
// erase_person; runs on main after BP-23 (needsProvider, D586).
import { describe, it, expect, afterEach, beforeAll } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { NOW, USERS_HEADER, count, csv, key } from "../support/research-extras";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { importFounderEvidence } from "@/lib/imports/founder";
import { detectChampionMoves } from "@/lib/research/champions";

// BP-23's modules and support do not exist on main yet: loaded by a path tsc does not follow,
// typed only as far as these tests use them.
type Ctx = { role: "owner"; ws: string; actorId: null };
interface DataRights {
  ERASE: { name: string; email: string; domain: string; marker: string };
  FRESH: unknown;
  T0: number;
  namedDrive(): { transport: unknown; put(name: string, body: string): string };
  readZip(bytes: Uint8Array): Map<string, string>;
  scanForPerson(db: Db): Promise<unknown[]>;
  seedPersonEverywhere(db: Db): Promise<{ ws: string; personId: string }>;
}
interface Dsr {
  logDsr(db: Db, ctx: Ctx, input: Record<string, unknown>): Promise<{ ok: true; data: unknown } | { ok: false; message: string }>;
  completeDsr(db: Db, ctx: Ctx, input: Record<string, unknown>): Promise<{ ok: boolean }>;
  exportPerson(db: Db, input: Record<string, unknown>): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; code: string }>;
}
interface Exporter {
  exportWorkspace(db: Db, input: Record<string, unknown>): Promise<{ ok: true; files: string[]; blob: Blob } | { ok: false; code: string }>;
}
let ERASE: DataRights["ERASE"];
let FRESH: DataRights["FRESH"];
let T0: DataRights["T0"];
let namedDrive: DataRights["namedDrive"];
let readZip: DataRights["readZip"];
let scanForPerson: DataRights["scanForPerson"];
let seedPersonEverywhere: DataRights["seedPersonEverywhere"];
let logDsr: Dsr["logDsr"];
let completeDsr: Dsr["completeDsr"];
let exportPerson: Dsr["exportPerson"];
let exportWorkspace: Exporter["exportWorkspace"];
beforeAll(async () => {
  const rightsSupport = "../support/" + "data-rights";
  const dsrPath = "../../src/lib/rights/" + "dsr";
  const exportPath = "../../src/lib/rights/" + "export";
  const dr = (await import(/* @vite-ignore */ rightsSupport)) as DataRights;
  ({ ERASE, FRESH, T0, namedDrive, readZip, scanForPerson, seedPersonEverywhere } = dr);
  ({ logDsr, completeDsr, exportPerson } = (await import(/* @vite-ignore */ dsrPath)) as Dsr);
  ({ exportWorkspace } = (await import(/* @vite-ignore */ exportPath)) as Exporter);
});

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
    // @spec: prompts/BP-25-research-extras.md "Imported rows and champions are suppression-checked, create no sendable person, and are covered by export and `erase_person` (BP-23 re-test)."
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
  it("a claim that cites their founder row (by email only) does not block the erasure; it goes with the row", async () => {
    // @spec: docs/spec/DATA_MODEL.md "Rows land as sources with provenance founder_input; personal data covered by export and erase_person"
    const p = await rig();
    const src = await db!.query<{ id: string }>(
      "select id from sources where workspace_id = $1 and provenance = 'founder_input' and position($2 in lower(snapshot_text)) > 0 limit 1",
      [p.ws, ERASE.email.toLowerCase()],
    );
    await db!.query(
      "insert into evidence_claims (workspace_id, subject, claim_text, quote, source_id, stated_or_inferred) values ($1, 'example.com', 'Uses the product weekly', 'uses it weekly', $2, 'stated')",
      [p.ws, src.rows[0].id],
    );
    const drive = namedDrive();
    const backup = { takeAndVerify: async () => ({ verified: true, fileId: drive.put("backup-fresh.gtmb", "fresh dump") }) };
    const logged = await logDsr(db!, owner(p.ws), { personId: p.personId, type: "delete", idempotencyId: key(), nowMs: T0 });
    if (!logged.ok) throw new Error(logged.message);
    const done = await completeDsr(db!, owner(p.ws), {
      requestId: (logged.data as { id: string }).id,
      signIn: FRESH,
      drive: drive.transport,
      keep: memoryBackend(),
      backup,
      idempotencyId: key(),
      nowMs: T0 + 86_400_000,
    });
    expect(done.ok).toBe(true);
    expect(await count(db!, "select 1 from evidence_claims where source_id = $1", [src.rows[0].id])).toBe(0);
    expect(await scanForPerson(db!)).toEqual([]);
  });
});
