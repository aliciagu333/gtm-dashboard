/**
 * Two proposed slots in a meeting-request draft (F-S5-04, D594). The founder picks 2 times from
 * their own calendar (no availability API, no new host or token); they are written in the
 * prospect's confirmed zone (people.time_zone, BP-12b), DST-safe through Intl. A missing zone is
 * never guessed (not from region): the founder's zone is shown with "their zone unknown". Each
 * time must be in the future and inside the shown zone's work hours (Mon–Fri 08:00–18:00).
 * SLOTS.pick rewrites the draft body, so any approval of the old text is voided (GC-A2/GC-A3).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export const WORK_START_HOUR = 8;
export const WORK_END_HOUR = 18;
export const ZONE_UNKNOWN = "their zone unknown";

export type SlotsCode = "need_two" | "outside_work_hours" | "in_past";
export type ProposeResult =
  | { ok: true; zone: string; zoneUnknown: boolean; lines: [string, string] }
  | { ok: false; code: SlotsCode; message: string };

export const SLOTS_MESSAGES: Record<SlotsCode, string> = {
  need_two: "Pick exactly 2 times.",
  outside_work_hours: "Pick times on a weekday between 8 am and 6 pm their time.",
  in_past: "Pick times that are still ahead.",
};

function parts(ms: number, zone: string): Record<string, string> {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return Object.fromEntries(f.formatToParts(ms).map((p) => [p.type, p.value]));
}

function hour24(ms: number, zone: string): number {
  const h = new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "2-digit", hourCycle: "h23" }).formatToParts(ms).find((p) => p.type === "hour")?.value;
  return Number(h);
}

/** True when the instant is Mon–Fri 08:00–18:00 in the zone. */
export function inWorkHours(ms: number, zone: string): boolean {
  const wd = parts(ms, zone).weekday;
  const h = hour24(ms, zone);
  return wd !== "Sat" && wd !== "Sun" && h >= WORK_START_HOUR && h < WORK_END_HOUR;
}

/** "London" from "Europe/London", "New York" from "America/New_York". */
export function zoneCity(zone: string): string {
  const last = zone.split("/").pop() ?? zone;
  return last.replace(/_/g, " ");
}

/** One slot line, e.g. "Fri 26 Mar, 10:00 AM London time" (plain spaces, no narrow no-break space). */
export function slotLine(ms: number, zone: string, zoneUnknown: boolean): string {
  const p = parts(ms, zone);
  const period = (p.dayPeriod ?? "").toUpperCase();
  const line = `${p.weekday} ${p.day} ${p.month}, ${p.hour}:${p.minute} ${period} ${zoneCity(zone)} time`;
  return zoneUnknown ? `${line} (${ZONE_UNKNOWN})` : line;
}

export function proposeSlots(a: { slotsMs: number[]; prospectZone: string | null; founderZone: string; nowMs: number }): ProposeResult {
  const slots = Array.isArray(a.slotsMs) ? a.slotsMs.filter((x) => Number.isFinite(x)) : [];
  const fail = (code: SlotsCode): ProposeResult => ({ ok: false, code, message: SLOTS_MESSAGES[code] });
  if (slots.length !== 2 || slots[0] === slots[1]) return fail("need_two");
  const zoneUnknown = !a.prospectZone;
  const zone = a.prospectZone || a.founderZone;
  if (slots.some((s) => s <= a.nowMs)) return fail("in_past");
  if (slots.some((s) => !inWorkHours(s, zone))) return fail("outside_work_hours");
  const sorted = [...slots].sort((x, y) => x - y);
  return { ok: true, zone, zoneUnknown, lines: [slotLine(sorted[0], zone, zoneUnknown), slotLine(sorted[1], zone, zoneUnknown)] };
}

/** The draft body with the slot lines placed before the sign-off (the last paragraph). */
export function bodyWithSlots(body: string, lines: string[]): string {
  // An earlier pick is replaced, never stacked.
  const kept = body.split("\n").filter((l) => !/^- .+ time( \(their zone unknown\))?$/.test(l));
  const text = kept.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd();
  const block = lines.map((l) => `- ${l}`).join("\n");
  const cut = text.lastIndexOf("\n\n");
  if (cut < 0) return `${text}\n\n${block}`;
  return `${text.slice(0, cut)}\n\n${block}${text.slice(cut)}`;
}

class SlotsRefusal extends Error {}

/** Writes a new body version for a reply draft and voids any live approval of it (GC-A2). */
export async function rewriteReplyDraft(tx: Pick<PgClient, "query">, ws: string, draftId: string, body: string, reason: string): Promise<number> {
  const v = await tx.query<{ v: number }>("select coalesce(max(version), 0)::int as v from message_bodies where reply_draft_id = $1", [draftId]);
  const next = Number(v.rows[0]?.v ?? 0) + 1;
  const subj = await tx.query<{ subject: string }>("select subject from message_bodies where reply_draft_id = $1 order by version desc, created_at desc limit 1", [draftId]);
  await tx.query("update approvals set undone_at = now(), void_reason = $2 where subject_type = 'reply' and subject_id = $1 and undone_at is null", [draftId, reason]);
  await tx.query("update reply_drafts set version = greatest(version + 1, $2), status = case when status = 'approved' then 'draft' else status end, approved_at = null where id = $1", [draftId, next]);
  await tx.query("insert into message_bodies (workspace_id, reply_draft_id, version, subject, body, author) values ($1, $2, $3, $4, $5, 'founder')", [
    ws,
    draftId,
    next,
    subj.rows[0]?.subject ?? "",
    body,
  ]);
  return next;
}

/**
 * SLOTS.pick "Pick 2 times": both written into the draft in the prospect's zone; any approval voided.
 * Read and checked inside the action's transaction, so a read right after the click sees the result.
 */
export async function pickSlots(
  db: Db,
  ctx: ActionContext,
  a: { draftId: string; slotsMs: number[]; founderZone: string; idempotencyId: string; nowMs: number },
): Promise<ActionResult<{ lines: [string, string]; zone: string; zoneUnknown: boolean }>> {
  return runAction(db, ctx, {
    name: "slots.pick",
    idempotencyId: a.idempotencyId,
    subject: a.draftId,
    input: { draftId: a.draftId, slotsMs: a.slotsMs },
    run: async (tx) => {
      const d = await tx.query<{ zone: string | null; body: string | null; status: string }>(
        `select p.time_zone as zone, d.status,
                (select m.body from message_bodies m where m.reply_draft_id = d.id order by m.version desc, m.created_at desc limit 1) as body
           from reply_drafts d left join replies r on r.id = d.reply_id left join people p on p.id = coalesce(r.person_id, d.person_id)
          where d.id::text = $1 and d.workspace_id = $2 for update of d`,
        [a.draftId, ctx.ws],
      );
      const row = d.rows[0];
      if (!row) throw new SlotsRefusal("We couldn't find that draft.");
      if (row.status === "sent") throw new SlotsRefusal("This reply was already sent.");
      const proposed = proposeSlots({ slotsMs: a.slotsMs, prospectZone: row.zone, founderZone: a.founderZone, nowMs: a.nowMs });
      if (!proposed.ok) throw new SlotsRefusal(proposed.message);
      await rewriteReplyDraft(tx, ctx.ws, a.draftId, bodyWithSlots(row.body ?? "", proposed.lines), "edit: proposed times changed the body");
      return { lines: proposed.lines, zone: proposed.zone, zoneUnknown: proposed.zoneUnknown };
    },
  }).catch((e: unknown) => {
    if (e instanceof SlotsRefusal) return { ok: false as const, code: "invalid" as const, message: e.message };
    throw e;
  });
}
