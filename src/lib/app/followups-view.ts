/**
 * BP-26 part 2 screens: what the follow-up panels read, and the actions they call (each through the
 * lib functions, which use the action wrapper). Panels: REGION.bulk and REENGAGE.add on Accounts,
 * NOTNOW.task on Today, SLOTS.pick, OOO.delegate and REFERRAL.accept on Replies, NOSHOW.slots on
 * Meetings. Nothing here sends: every message is a draft that needs the Owner's approval.
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { REGION_OPTIONS } from "@/lib/compliance/region";
import { setRegionBulk } from "@/lib/people/bulk-region";
import { reEngage } from "@/lib/followups/re-engage";
import { setNotNowDate, windowStartMs, NOT_NOW_DAYS } from "@/lib/followups/not-now";
import { RECONTACT_REASONS } from "@/lib/followups/recontact";
import { pickSlots, proposeSlots, proposedSlotLine, inWorkHours } from "@/lib/meetings/slots";
import { confirmDelegate } from "@/lib/followups/ooo-delegate";
import { acceptReferral, findReferral } from "@/lib/followups/referral";
import { runNoShowScan } from "@/lib/followups/no-show";
import { partsInZone, wallToEpoch } from "@/lib/jobs/schedule";

export type Outcome = { ok: boolean; message: string };
const DAY = 86_400_000;
const idem = (label: string) => `${label}:${crypto.randomUUID()}`;
const ctxOf = (ws: string): ActionContext => ({ role: "owner", ws, actorId: null });

export { REGION_OPTIONS, NOT_NOW_DAYS, RECONTACT_REASONS };

// ---- Accounts: Set region (REGION.bulk) and Re-engage (REENGAGE.add) -------------------------
export interface RegionPerson {
  id: string;
  name: string;
  company: string;
}

export async function loadRegionPeople(db: Db, ws: string): Promise<RegionPerson[]> {
  const r = await db.query<RegionPerson>(
    `select p.id, p.name, a.name as company from people p join accounts a on a.id = p.account_id
      where p.workspace_id = $1 and p.region = 'unknown' order by p.created_at, p.name limit 100`,
    [ws],
  );
  return r.rows;
}

export async function bulkRegion(db: Db, ws: string, personIds: string[], region: string): Promise<Outcome & { skipped: Array<{ name: string; reason: string }> }> {
  const r = await setRegionBulk(db, ctxOf(ws), { personIds, region, idempotencyId: idem("region.bulk") });
  if (!r.ok) return { ok: false, message: r.message, skipped: [] };
  const n = r.data?.updated.length ?? 0;
  const skipped = (r.data?.skipped ?? []).map((s) => ({ name: s.name, reason: s.reason }));
  return { ok: true, message: `${n} ${n === 1 ? "person" : "people"} updated.`, skipped };
}

export interface EndedAccount {
  id: string;
  name: string;
  status: string;
}

export async function loadEndedAccounts(db: Db, ws: string): Promise<EndedAccount[]> {
  const r = await db.query<EndedAccount>(
    `select a.id, a.name, a.status from accounts a
      where a.workspace_id = $1 and (a.status = 'lost'
         or (a.status = 'in_sequence' and exists (select 1 from sequences s where s.account_id = a.id and s.status = 'ended')
             and not exists (select 1 from sequences s where s.account_id = a.id and s.status not in ('ended','superseded','cancelled'))))
      order by a.name limit 50`,
    [ws],
  );
  return r.rows;
}

export async function reEngageAccount(db: Db, ws: string, accountId: string, nowMs: number): Promise<Outcome> {
  const r = await reEngage(db, ctxOf(ws), { accountId, idempotencyId: idem("reengage"), nowMs });
  if (!r.ok) return { ok: false, message: r.message };
  return { ok: true, message: `Back to watch. ${r.data?.reason ?? ""}`.trim() };
}

// ---- Today: not-now follow-ups (NOTNOW.task) -----------------------------------------------
export interface NotNowTask {
  id: string;
  personName: string;
  company: string;
  dueMs: number;
  startMs: number;
}

export async function loadNotNow(db: Db, ws: string): Promise<NotNowTask[]> {
  const r = await db.query<{ id: string; person: string | null; company: string | null; due_ms: number; source_ref: string; created_ms: number }>(
    `select t.id, p.name as person, a.name as company, (extract(epoch from t.due_at) * 1000)::float8 as due_ms, t.source_ref,
            (extract(epoch from t.created_at) * 1000)::float8 as created_ms
       from tasks t left join people p on p.id = t.person_id left join accounts a on a.id = t.account_id
      where t.workspace_id = $1 and t.kind = 'not_now' and t.status = 'open' order by t.due_at limit 20`,
    [ws],
  );
  const out: NotNowTask[] = [];
  for (const x of r.rows) {
    out.push({ id: x.id, personName: x.person ?? "Someone", company: x.company ?? "", dueMs: Number(x.due_ms), startMs: await windowStartMs(db, x.source_ref, Number(x.created_ms)) });
  }
  return out;
}

export async function saveNotNowDate(db: Db, ws: string, taskId: string, dueAtMs: number, nowMs: number): Promise<Outcome> {
  const r = await setNotNowDate(db, ctxOf(ws), { taskId, dueAtMs, idempotencyId: idem("notnow"), nowMs });
  return r.ok ? { ok: true, message: "Follow-up date saved." } : { ok: false, message: r.message };
}

// ---- Replies: proposed slots (SLOTS.pick) ---------------------------------------------------
export interface SlotDraft {
  draftId: string;
  personName: string;
  zone: string | null;
}

export async function loadSlotDrafts(db: Db, ws: string): Promise<SlotDraft[]> {
  const r = await db.query<{ id: string; name: string | null; zone: string | null }>(
    `select d.id, p.name, p.time_zone as zone from reply_drafts d join replies r on r.id = d.reply_id left join people p on p.id = r.person_id
      where d.workspace_id = $1 and r.intent = 'meeting_request' and d.status in ('draft','held','approved') order by d.created_at desc limit 10`,
    [ws],
  );
  return r.rows.map((x) => ({ draftId: x.id, personName: x.name ?? "them", zone: x.zone }));
}

/** Candidate times: 10:00 and 14:00 on the next weekdays, in the shown zone, inside work hours. */
export function candidateSlots(nowMs: number, zone: string, count = 6): number[] {
  const out: number[] = [];
  for (let d = 1; d <= 10 && out.length < count; d++) {
    const p = partsInZone(nowMs + d * DAY, zone);
    for (const h of [10, 14]) {
      const t = wallToEpoch(p.y, p.mo, p.d, h, 0, zone);
      if (t > nowMs && inWorkHours(t, zone) && out.length < count) out.push(t);
    }
  }
  return out;
}

export function candidateLabel(ms: number, zone: string, zoneUnknown: boolean): string {
  return proposedSlotLine(ms, zone, zoneUnknown);
}

export async function useSlots(db: Db, ws: string, draftId: string, slotsMs: number[], founderZone: string, nowMs: number): Promise<Outcome & { lines: string[] }> {
  const r = await pickSlots(db, ctxOf(ws), { draftId, slotsMs, founderZone, idempotencyId: idem("slots"), nowMs });
  if (!r.ok) return { ok: false, message: r.message, lines: [] };
  return { ok: true, message: "Added to the draft. Any earlier approval of it was cleared, so approve it again.", lines: r.data?.lines ?? [] };
}

export { proposeSlots };

// ---- Replies: out-of-office delegate (OOO.delegate) -------------------------------------------
export interface OooItem {
  taskId: string;
  personName: string;
  pausedUntil: string | null;
  delegate: { name: string; email: string } | null;
}

export async function loadOoo(db: Db, ws: string): Promise<OooItem[]> {
  const r = await db.query<{ id: string; note: string | null; name: string | null; resume_on: string | null }>(
    `select t.id, t.note, p.name, r.resume_on::text as resume_on from tasks t
       left join people p on p.id = t.person_id left join replies r on r.id::text = t.source_ref
      where t.workspace_id = $1 and t.kind = 'ooo_delegate' and t.status = 'open' order by t.created_at desc limit 10`,
    [ws],
  );
  return r.rows.map((x) => {
    let delegate: OooItem["delegate"] = null;
    try {
      const d = JSON.parse(x.note ?? "") as { name?: unknown; email?: unknown };
      if (typeof d.name === "string" && typeof d.email === "string") delegate = { name: d.name, email: d.email };
    } catch {
      delegate = null;
    }
    return { taskId: x.id, personName: x.name ?? "They", pausedUntil: x.resume_on, delegate };
  });
}

export async function addDelegate(db: Db, ws: string, taskId: string, name: string, nowMs: number): Promise<Outcome> {
  const r = await confirmDelegate(db, ctxOf(ws), { taskId, idempotencyId: idem("ooo.delegate"), nowMs });
  return r.ok ? { ok: true, message: `${name} added as a contact. Nothing was sent.` } : { ok: false, message: r.message };
}

// ---- Replies: referral (REFERRAL.accept) -----------------------------------------------------
export interface ReferralItem {
  replyId: string;
  fromName: string;
  name: string;
  email: string;
}

export async function loadReferrals(db: Db, ws: string): Promise<ReferralItem[]> {
  const r = await db.query<{ id: string; name: string | null; body: string | null }>(
    `select r.id, p.name, b.body_text as body from replies r left join people p on p.id = r.person_id left join reply_bodies b on b.reply_id = r.id
      where r.workspace_id = $1 and r.intent = 'referral'
        and not exists (select 1 from tasks t where t.kind = 'referral' and t.source_ref = r.id::text)
      order by r.received_at desc limit 10`,
    [ws],
  );
  const out: ReferralItem[] = [];
  for (const x of r.rows) {
    const ref = findReferral(x.body ?? "");
    if (ref) out.push({ replyId: x.id, fromName: x.name ?? "They", name: ref.name, email: ref.email });
  }
  return out;
}

export async function addReferral(db: Db, ws: string, item: ReferralItem, permissionAsked: boolean, nowMs: number): Promise<Outcome> {
  const r = await acceptReferral(db, ctxOf(ws), { replyId: item.replyId, name: item.name, email: item.email, permissionAsked, idempotencyId: idem("referral"), nowMs });
  return r.ok ? { ok: true, message: `${item.name} added. Their company is now top priority on Accounts.` } : { ok: false, message: r.message };
}

// ---- Meetings: no-show (NOSHOW.slots) -----------------------------------------------------
export interface NoShowItem {
  meetingId: string;
  personName: string;
  startsMs: number;
  draftBody: string | null;
}

export async function loadNoShows(db: Db, ws: string): Promise<NoShowItem[]> {
  const r = await db.query<{ id: string; name: string | null; starts_ms: number; body: string | null }>(
    `select m.id, p.name, (extract(epoch from m.starts_at) * 1000)::float8 as starts_ms,
            (select b.body from tasks t join message_bodies b on b.reply_draft_id = t.draft_id
              where t.kind = 'no_show_slots' and t.source_ref = m.id::text order by b.version desc limit 1) as body
       from meetings m left join people p on p.id = m.person_id
      where m.workspace_id = $1 and m.status = 'no_show' order by m.starts_at desc limit 10`,
    [ws],
  );
  return r.rows.map((x) => ({ meetingId: x.id, personName: x.name ?? "They", startsMs: Number(x.starts_ms), draftBody: x.body }));
}

export async function offerNewTimes(db: Db, ws: string, founderZone: string, nowMs: number): Promise<Outcome> {
  await runNoShowScan(db, { ws, nowMs, founderZone });
  // D256: a missed meeting whose next 48 hours hold no 2 work-hour slots (a Friday afternoon, for
  // example) gets no draft; say so instead of reporting a draft that does not exist.
  const left = await db.query<{ n: number }>(
    `select count(*)::int as n from meetings m
      where m.workspace_id = $1 and m.status = 'no_show'
        and not exists (select 1 from tasks t where t.kind = 'no_show_slots' and t.source_ref = m.id::text)`,
    [ws],
  );
  if ((left.rows[0]?.n ?? 0) > 0)
    return { ok: false, message: "No 2 open times in their work hours in the next 48 hours, so no draft yet. Try again on their next work day." };
  return { ok: true, message: "Draft ready: it needs your approval before anything sends." };
}
