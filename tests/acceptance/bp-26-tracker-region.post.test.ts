// Split from bp-26-tracker-region.test.ts (tests-first d26e19e), tests verbatim: BP-26 part 2 (D596), needs BP-11 (setPersonRegion, createSuppressor) and BP-09 (approveSequence).
// Listed in tests/ci-exclusions.json needsProvider. Modules not on main yet load through a path tsc
// does not follow (top-level await), so typecheck passes before the provider merges.
// BP-26 acceptance (tests-first, tests-ahead draft): other channels in the setup tracker (F-S4-14)
// and bulk recipient region (F-S4-17, D594).
//
// Module API these tests fix (BP-26):
//                             readChannelTracks(db, { ws }) -> Array<{ track, items: Array<{ key, label, done }>, nextStep: string }>
//                             tickTrackItem(db, ctx, { track, itemKey, done, idempotencyId, nowMs }) -> ActionResult   (writes track_items)
//   @/lib/people/bulk-region  setRegionBulk(db, ctx, { personIds, region, idempotencyId })
//                               -> ActionResult<{ updated: string[], skipped: Array<{ personId, name, reason }> }>
//                             It calls BP-11's setPersonRegion (src/lib/compliance/region.ts) per person: never a second code path.
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { openMemoryDb, type Db } from "../support/db";
import { T0, auditCount, idem, ownerCtx, seedAccount, seedSteps, stepStatuses, suppress, wsOf, type World } from "../support/bp26";
import { setPersonRegion, approveSequence } from "../support/seams-bp26.post";
const { setRegionBulk } = (await import(/* @vite-ignore */ "../../src/lib/people/" + "bulk-region")) as any;


let db: Db | null = null;
let db2: Db | null = null;
afterEach(async () => {
  await db?.close();
  await db2?.close();
  db = db2 = null;
});


/** 20 people on 4 accounts (5 each), region unknown; person 7 is suppressed. */
async function twentyPeople(d: Db): Promise<{ worlds: World[]; ids: string[]; suppressedId: string; suppressedName: string }> {
  const worlds: World[] = [];
  for (let a = 0; a < 4; a++) {
    worlds.push(
      await seedAccount(d, {
        name: `Company ${a + 1}`,
        domain: `c${a + 1}.example.com`,
        people: Array.from({ length: 5 }, (_, i) => ({ name: `Person ${a * 5 + i + 1}`, email: `p${a * 5 + i + 1}@c${a + 1}.example.com`, region: "unknown" as const })),
      }),
    );
  }
  const people = worlds.flatMap((w) => w.people);
  await suppress(d, worlds[1].ws, people[6].email);
  return { worlds, ids: people.map((p) => p.id), suppressedId: people[6].id, suppressedName: people[6].name };
}

const regions = async (d: Db) =>
  (await d.query<{ email: string; region: string }>("select email, region from people order by email")).rows;

describe("BP-26 bulk set recipient region (F-S4-17, D594)", () => {
  it("20 selected rows including a suppressed person: one action, the suppressed one skipped and named, the rest equal 20 single edits", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Bulk region over 20 rows with a suppressed person skips and names them and equals 20 single edits; added notices block unsent approved steps."
    db = await openMemoryDb();
    const a = await twentyPeople(db);
    const r = await setRegionBulk(db, ownerCtx(a.worlds[0].ws), { personIds: a.ids, region: "eu", idempotencyId: idem("bulk") });
    expect(r.ok).toBe(true);
    if (!r.ok || !r.data) return;
    expect(r.data.updated).toHaveLength(19);
    expect(r.data.skipped).toHaveLength(1);
    expect(r.data.skipped[0].personId).toBe(a.suppressedId);
    expect(r.data.skipped[0].name).toBe(a.suppressedName);
    expect(r.data.skipped[0].reason.length).toBeGreaterThan(0);

    db2 = await openMemoryDb();
    const b = await twentyPeople(db2);
    for (const id of b.ids) {
      if (id === b.suppressedId) continue;
      expect((await setPersonRegion(db2, ownerCtx(b.worlds[0].ws), { personId: id, region: "eu", idempotencyId: idem("single") })).ok).toBe(true);
    }
    expect(await regions(db)).toEqual(await regions(db2));
    const sup = (await regions(db)).find((p) => p.email === "p7@c2.example.com");
    expect(sup?.region).toBe("unknown");
  });

  it("the bulk action goes through BP-11's single-edit function, never a second code path", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "The region gate is one function: bulk region edit uses the same action as the single edit, never a second path"
    const src = readFileSync(path.join(ROOT, "src", "lib", "people", "bulk-region.ts"), "utf8");
    expect(src).toMatch(/from\s+["'](@\/lib|\.\.)\/compliance\/region["']/);
    expect(src).toMatch(/setPersonRegion\s*\(/);
    expect(src).not.toMatch(/update\s+people\s+set\s+region/i);
  });

  it("a region must be chosen: the AI never guesses one, so a missing or made-up region is refused and nothing changes", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "the AI never guesses a region (D108)"
    db = await openMemoryDb();
    const a = await twentyPeople(db);
    const before = await regions(db);
    for (const region of ["", "auto", "guess", "emea"]) {
      expect((await setRegionBulk(db, ownerCtx(a.worlds[0].ws), { personIds: a.ids, region: region as never, idempotencyId: idem("bad") })).ok).toBe(false);
    }
    expect(await regions(db)).toEqual(before);
    const src = readFileSync(path.join(ROOT, "src", "lib", "people", "bulk-region.ts"), "utf8");
    expect(src).not.toMatch(/@\/lib\/ai\/|anthropic/i);
  });

  it("a change that adds a required notice blocks that person's approved unsent steps until the Owner re-approves (GC-A2)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "a change adding a required notice to a person with unsent approved steps blocks those steps until the Owner re-approves (GC-A2)"
    db = await openMemoryDb();
    const w = await seedAccount(db, { people: [{ region: "us" }] });
    const steps = await seedSteps(db, w, ["sent", "approved", "approved"]);
    const r = await setRegionBulk(db, ownerCtx(w.ws), { personIds: [w.people[0].id], region: "eu", idempotencyId: idem("eu") });
    expect(r.ok).toBe(true);
    expect(await stepStatuses(db, w.people[0].id)).toEqual(["sent", "blocked", "blocked"]);
    const seq = (await db.query<{ id: string }>("select sequence_id as id from sequence_steps where id = $1", [steps[1]])).rows[0].id;
    expect((await approveSequence(db, ownerCtx(w.ws), { sequenceId: seq, version: 2, idempotencyId: idem("reapprove") })).ok).toBe(true);
    expect(await stepStatuses(db, w.people[0].id)).toEqual(["sent", "approved", "approved"]);
  });

  it("a change that adds no notice (unknown to us) leaves approved steps approved", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Bulk "Set region": same action and gate as the single edit"
    db = await openMemoryDb();
    const w = await seedAccount(db, { people: [{ region: "unknown" }] });
    await seedSteps(db, w, ["approved"]);
    expect((await setRegionBulk(db, ownerCtx(w.ws), { personIds: [w.people[0].id], region: "us", idempotencyId: idem("us") })).ok).toBe(true);
    expect(await stepStatuses(db, w.people[0].id)).toEqual(["approved"]);
  });
});
