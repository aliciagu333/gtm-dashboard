/**
 * Other channels in the setup tracker (BP-26, F-S4-14, Tier 2): founders who sell through warm
 * intros, events and dinners, group chats or demo slots get their own short checklist and one
 * next step per track. Ticks are stored in track_items (D590), one row per (track, item), through
 * the action wrapper (audit row track.tick). Nothing here contacts anyone.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";

export type ChannelTrack = "warm_intros" | "events" | "group_chats" | "demo_slots";

export interface TrackItemDef {
  key: string;
  label: string;
  /** What to do next when this is the first item not yet done. */
  next: string;
}

export interface TrackDef {
  track: ChannelTrack;
  label: string;
  items: TrackItemDef[];
}

export const CHANNEL_TRACKS: TrackDef[] = [
  {
    track: "warm_intros",
    label: "Warm intros",
    items: [
      { key: "list_10_people", label: "List 10 people who know your buyers", next: "Write down 10 people who already know the kind of buyer you want." },
      { key: "ask_two_for_intro", label: "Ask two of them for one intro each", next: "Ask two of them for one intro each, with a two-line blurb they can forward." },
      { key: "thank_and_update", label: "Thank them and say what happened", next: "Thank everyone who made an intro and tell them how it went." },
    ],
  },
  {
    track: "events",
    label: "Events and dinners",
    items: [
      { key: "pick_one_event", label: "Pick one event your buyers attend", next: "Pick one event or dinner in the next month where your buyers will be." },
      { key: "list_who_attends", label: "List who you want to meet there", next: "List the five people you most want to meet there." },
      { key: "follow_up_within_2_days", label: "Follow up within 2 days", next: "Follow up with each person you met within 2 days." },
    ],
  },
  {
    track: "group_chats",
    label: "Group chats and communities",
    items: [
      { key: "join_two_groups", label: "Join two groups your buyers use", next: "Join two groups or communities where your buyers talk shop." },
      { key: "answer_before_asking", label: "Answer three questions before asking", next: "Answer three questions there before you mention what you sell." },
      { key: "share_one_useful_thing", label: "Share one useful thing", next: "Share one useful thing you learned, with no pitch attached." },
    ],
  },
  {
    track: "demo_slots",
    label: "Demo slots",
    items: [
      { key: "block_two_slots", label: "Block two demo slots a week", next: "Block two 30-minute demo slots a week in your calendar." },
      { key: "share_booking_link", label: "Share your booking link", next: "Put your booking link where interested people will see it." },
      { key: "prepare_demo_story", label: "Prepare a 10-minute demo story", next: "Write the 10-minute story your demo tells, from problem to result." },
    ],
  },
];

export interface TrackView {
  track: ChannelTrack;
  label: string;
  items: Array<{ key: string; label: string; done: boolean }>;
  nextStep: string;
}

const ALL_DONE = "All done here. Keep it going at your own pace.";

/** The four tracks with what is ticked and each track's next step (read-only). */
export async function readChannelTracks(db: Db, o: { ws: string }): Promise<TrackView[]> {
  const r = await db.query<{ track: string; item_key: string }>(
    "select track, item_key from track_items where workspace_id = $1 and done_at is not null",
    [o.ws],
  );
  const done = new Set(r.rows.map((x) => `${x.track}:${x.item_key}`));
  return CHANNEL_TRACKS.map((t) => {
    const items = t.items.map((i) => ({ key: i.key, label: i.label, done: done.has(`${t.track}:${i.key}`) }));
    const first = t.items.find((i) => !done.has(`${t.track}:${i.key}`));
    return { track: t.track, label: t.label, items, nextStep: first ? first.next : ALL_DONE };
  });
}

export interface TickInput {
  track: ChannelTrack;
  itemKey: string;
  done: boolean;
  idempotencyId: string;
  nowMs: number;
}

/** TRACK.channel: tick or untick one item; the track's next step moves with it. */
export async function tickTrackItem(db: Db, ctx: ActionContext, i: TickInput): Promise<ActionResult<{ track: ChannelTrack; itemKey: string; done: boolean }>> {
  const def = CHANNEL_TRACKS.find((t) => t.track === i.track);
  const item = def?.items.find((x) => x.key === i.itemKey);
  return runAction(db, ctx, {
    name: "track.tick",
    idempotencyId: i.idempotencyId,
    input: i,
    subject: `${i.track}:${i.itemKey}`,
    validate: () => (def && item ? true : "That checklist item doesn't exist."),
    run: async (tx) => {
      const t = def as TrackDef;
      const doneKeys = new Set(
        (await tx.query<{ item_key: string }>("select item_key from track_items where workspace_id = $1 and track = $2 and done_at is not null", [ctx.ws, i.track])).rows.map(
          (x) => x.item_key,
        ),
      );
      if (i.done) doneKeys.add(i.itemKey);
      else doneKeys.delete(i.itemKey);
      const next = t.items.find((x) => !doneKeys.has(x.key))?.next ?? ALL_DONE;
      await tx.query(
        `insert into track_items (workspace_id, track, item_key, done_at, next_step)
         values ($1, $2, $3, case when $4 then to_timestamp($5::double precision / 1000) end, $6)
         on conflict (workspace_id, track, item_key) do update set done_at = excluded.done_at, next_step = excluded.next_step`,
        [ctx.ws, i.track, i.itemKey, i.done, i.nowMs, next],
      );
      return { track: i.track, itemKey: i.itemKey, done: i.done };
    },
  });
}
