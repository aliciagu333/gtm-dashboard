// Split from bp-25-evidence-champions.test.ts (tests-first c8d7b26) because these tests need BP-11's
// createSuppressor; run on main after BP-11 (needsProvider, D586).
import { describe, it, expect, afterEach, beforeAll } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { NOW, USERS_HEADER, count, csv, key, seedWorkspace } from "../support/research-extras";
import { importFounderEvidence } from "@/lib/imports/founder";
import { detectChampionMoves } from "@/lib/research/champions";

// BP-11's suppress() and BP-23's support do not exist on main yet: loaded by a path tsc does not
// follow, typed only as far as these tests use them.
type Suppressor = { suppress(ws: string, target: { email?: string; domain?: string }, reason: string): Promise<void> };
let createSuppressor: (db: Db, deps: { drive: unknown }) => Suppressor;
let namedDrive: () => { transport: unknown };
beforeAll(async () => {
  const suppressPath = "../../src/lib/suppression/" + "suppress";
  const rightsSupport = "../support/" + "data-rights";
  ({ createSuppressor } = (await import(/* @vite-ignore */ suppressPath)) as { createSuppressor: typeof createSuppressor });
  ({ namedDrive } = (await import(/* @vite-ignore */ rightsSupport)) as { namedDrive: typeof namedDrive });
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

describe("BP-25 founder input as evidence (F-S2-14)", () => {
  it("a waitlist row that is already suppressed is skipped and named", async () => {
    // @spec: prompts/BP-25-research-extras.md "suppressed addresses skipped and named"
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
});

describe("BP-25 champion graph from own data (F-S2-19, D584)", () => {
  it("a bounce on a known champion followed by a new-domain sign-up is a move detected by bounce", async () => {
    // @spec: prompts/BP-25-research-extras.md "a bounce on a known champion followed by a new-domain sign-up"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await imp(db, ctx.ws, "wins", users([["Sam Roe", "sam@oldco2.example", "oldco2.example", "Won 2025"]]));
    await createSuppressor(db, { drive: namedDrive().transport }).suppress(ctx.ws, { email: "sam@oldco2.example" }, "hard_bounce");
    await imp(db, ctx.ws, "waitlist", users([["Sam Roe", "sam@newco2.example", "newco2.example", "Joined the waitlist"]]));
    const moves = await detectChampionMoves(db, ctx.ws, { nowMs: NOW });
    expect(moves.map((m: { detectedBy: string; toDomain: string }) => [m.detectedBy, m.toDomain])).toEqual([["bounce", "newco2.example"]]);
  });
});
