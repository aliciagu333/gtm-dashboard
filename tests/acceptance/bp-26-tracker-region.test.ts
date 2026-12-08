// BP-26 acceptance (tests-first, tests-ahead draft): other channels in the setup tracker (F-S4-14)
// and bulk recipient region (F-S4-17, D594). The bulk-region tests moved verbatim to
// bp-26-tracker-region.post.test.ts (BP-26 part 2, D596).
//
// Module API these tests fix (BP-26):
//   @/lib/setup/tracks        CHANNEL_TRACKS: Array<{ track: "warm_intros" | "events" | "group_chats" | "demo_slots", label, items: Array<{ key, label }> }>
//                             readChannelTracks(db, { ws }) -> Array<{ track, items: Array<{ key, label, done }>, nextStep: string }>
//                             tickTrackItem(db, ctx, { track, itemKey, done, idempotencyId, nowMs }) -> ActionResult   (writes track_items)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, auditCount, idem, ownerCtx, seedAccount, wsOf } from "../support/bp26";
import { CHANNEL_TRACKS as TRACK_DEFS, readChannelTracks as readTracks, tickTrackItem } from "@/lib/setup/tracks";

type TrackDef = { track: string; label: string; items: Array<{ key: string; label: string }> };
type TrackView = { track: string; items: Array<{ key: string; label: string; done: boolean }>; nextStep: string };
const CHANNEL_TRACKS = TRACK_DEFS as TrackDef[];
const readChannelTracks = (d: Db, o: { ws: string }): Promise<TrackView[]> => readTracks(d, o);

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-26 other channels in the setup tracker (F-S4-14)", () => {
  it("warm intros, events and dinners, group chats and demo slots each have their own checklist and next step", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Each other channel has its checklist and next step."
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
    // @spec: prompts/BP-26-sending-reply-extras.md "Other channels in the setup tracker (warm intros, events, group chats, demo slots): own checklist and next step in `track_items`."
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
    // @spec: prompts/BP-26-sending-reply-extras.md "Other channels in the setup tracker (warm intros, events, group chats, demo slots): own checklist and next step in `track_items`."
    db = await openMemoryDb();
    const ws = await wsOf(db);
    expect((await tickTrackItem(db, ownerCtx(ws), { track: "cold_calls" as never, itemKey: "x", done: true, idempotencyId: idem("t"), nowMs: T0 })).ok).toBe(false);
    expect((await tickTrackItem(db, ownerCtx(ws), { track: "events", itemKey: "no_such_item", done: true, idempotencyId: idem("t"), nowMs: T0 })).ok).toBe(false);
    expect((await db.query("select 1 from track_items")).rows).toHaveLength(0);
  });
});
