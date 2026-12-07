// BP-26 acceptance (tests-first, tests-ahead draft): other channels in the setup tracker (F-S4-14)
// and bulk recipient region (F-S4-17, D594).
//
// Module API these tests fix (BP-26):
//   @/lib/setup/tracks        CHANNEL_TRACKS: Array<{ track: "warm_intros" | "events" | "group_chats" | "demo_slots", label, items: Array<{ key, label }> }>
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
import { setPersonRegion, approveSequence } from "../support/seams-bp26";
import { CHANNEL_TRACKS as TRACK_DEFS, readChannelTracks as readTracks, tickTrackItem } from "@/lib/setup/tracks";
import { setRegionBulk } from "@/lib/people/bulk-region";

type TrackDef = { track: string; label: string; items: Array<{ key: string; label: string }> };
type TrackView = { track: string; items: Array<{ key: string; label: string; done: boolean }>; nextStep: string };
const CHANNEL_TRACKS = TRACK_DEFS as TrackDef[];
const readChannelTracks = (d: Db, o: { ws: string }): Promise<TrackView[]> => readTracks(d, o);

let db: Db | null = null;
let db2: Db | null = null;
afterEach(async () => {
  await db?.close();
  await db2?.close();
  db = db2 = null;
});

describe("BP-26 other channels in the setup tracker (F-S4-14)", () => {
  it("warm intros, events and dinners, group chats and demo slots each have their own checklist and next step", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Given each other channel Then it has its own checklist and next step in the tracker (F-S4-14)."
    expect(CHANNEL_TRACKS.map((t) => t.track).sort()).toEqual(["demo_slots", "events", "group_chats", "warm_intros"]);
    for (const t of CHANNEL_TRACKS) {
      expect(t.items.length).toBeGreaterThanOrEqual(2);
      expect(new Set(t.items.map((i) => i.key)).size).toBe(t.items.length);
    }
    const keySets = CHANNEL_TRACKS.map((t) => t.items.map((i) => i.key).join("|"));
    expect(new Set(keySets).size).toBe(CHANNEL_TRACKS.length); // not one shared checklist
    db = await openMemoryDb();
    const tracks = await readChannelTracks(db, { ws: await wsOf(db) });
    expect(tracks.map((t) => t.track).sort()).toEqual(["demo_slots", "events", "group_chats", "warm_intros"]);
    for (const t of tracks) {
      expect(t.items.every((i) => i.done === false)).toBe(true);
      expect(t.nextStep.length).toBeGreaterThan(0);
    }
  });

  it("ticking an item saves it in track_items and moves that track's next step on; other tracks are untouched", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "| TRACK.channel |"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const before = await readChannelTracks(db, { ws });
    const intros = before.find((t) => t.track === "warm_intros")!;
    const r = await tickTrackItem(db, ownerCtx(ws), { track: "warm_intros", itemKey: intros.items[0].key, done: true, idempotencyId: idem("tick"), nowMs: T0 });
    expect(r.ok).toBe(true);
    const row = await db.query<{ track: string; done: boolean }>("select track, done_at is not null as done from track_items where track = 'warm_intros'");
    expect(row.rows).toEqual([{ track: "warm_intros", done: true }]);
    const after = await readChannelTracks(db, { ws });
    const intros2 = after.find((t) => t.track === "warm_intros")!;
    expect(intros2.items[0].done).toBe(true);
    expect(intros2.nextStep).not.toBe(intros.nextStep);
    for (const t of after.filter((x) => x.track !== "warm_intros")) {
      expect(t).toEqual(before.find((b) => b.track === t.track));
    }
    expect(await auditCount(db, "track.%")).toBe(1);
  });

  it("an unknown track or item is refused and nothing is saved", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Other channels in the setup tracker (F-S4-14): warm intros, events and dinners, group chats, demo slots, each with its own checklist and next step, stored in `track_items`."
    db = await openMemoryDb();
    const ws = await wsOf(db);
    expect((await tickTrackItem(db, ownerCtx(ws), { track: "cold_calls" as never, itemKey: "x", done: true, idempotencyId: idem("t"), nowMs: T0 })).ok).toBe(false);
    expect((await tickTrackItem(db, ownerCtx(ws), { track: "events", itemKey: "no_such_item", done: true, idempotencyId: idem("t"), nowMs: T0 })).ok).toBe(false);
    expect((await db.query("select 1 from track_items")).rows).toHaveLength(0);
  });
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
    // @spec: prompts/BP-26-sending-reply-extras.md "Given 20 selected rows including a suppressed person Then one action sets their region, the suppressed one is skipped and named, and the result equals 20 single edits (F-S4-17)."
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
    // @spec: prompts/BP-26-sending-reply-extras.md "the same action and region-gate function as BP-11's single edit, never a second code path"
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
    // @spec: prompts/BP-26-sending-reply-extras.md "a change that adds a required notice to a person with unsent approved steps blocks those steps until the Owner re-approves (GC-A2)"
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
    // @spec: prompts/BP-26-sending-reply-extras.md "Bulk set recipient region (F-S4-17)"
    db = await openMemoryDb();
    const w = await seedAccount(db, { people: [{ region: "unknown" }] });
    await seedSteps(db, w, ["approved"]);
    expect((await setRegionBulk(db, ownerCtx(w.ws), { personIds: [w.people[0].id], region: "us", idempotencyId: idem("us") })).ok).toBe(true);
    expect(await stepStatuses(db, w.people[0].id)).toEqual(["approved"]);
  });
});
