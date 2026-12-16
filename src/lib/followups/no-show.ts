/**
 * No-show (F-S5-07, D594, JOB-44): a meeting marked "They didn't show" gets one task and a draft
 * offering 2 new times within 48 hours, inside the prospect's work hours, in their confirmed zone.
 * The draft needs the Owner's approval like any reply; nothing sends. The scan runs while the app
 * is open (every NO_SHOW_SCAN_PERIOD_MS, so within 1 hour of the missed start) and at the next
 * open before any send job (jobs/on-open). A re-run makes no second task (unique kind+source).
 */
import type { Db } from "../db/open";
import { inWorkHours, proposedSlotLine, ZONE_UNKNOWN } from "../meetings/slots";
import { insertTaskOnce } from "./common";

export const NO_SHOW_SCAN_JOB = "no_show_scan";
export const NO_SHOW_SCAN_PERIOD_MS = 15 * 60_000;
const HOUR = 3_600_000;
const WINDOW_MS = 48 * HOUR;

/**
 * Two new times within 48 hours of `nowMs`, on the hour, at least 2 hours ahead, inside the
 * prospect's work hours (and the founder's when the two overlap), on different days when possible.
 */
export function noShowSlots(nowMs: number, prospectZone: string, founderZone: string): [number, number] | null {
  const first = Math.ceil((nowMs + 2 * HOUR) / HOUR) * HOUR;
  const fits: number[] = [];
  const both: number[] = [];
  for (let t = first; t <= nowMs + WINDOW_MS; t += HOUR) {
    if (!inWorkHours(t, prospectZone)) continue;
    fits.push(t);
    if (inWorkHours(t, founderZone)) both.push(t);
  }
  const pool = both.length >= 2 ? both : fits;
  if (pool.length < 2) return null;
  const day = (t: number) => new Intl.DateTimeFormat("en-CA", { timeZone: prospectZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(t);
  const a = pool[0];
  const b = pool.find((t) => day(t) !== day(a)) ?? pool.find((t) => t >= a + 3 * HOUR) ?? pool[1];
  return [a, b];
}

function draftBody(firstName: string, lines: string[]): string {
  return [`Hi ${firstName},`, "", "Sorry we missed each other. Would either of these work for a new time?", "", ...lines.map((l) => `- ${l}`), "", "Thanks"].join("\n");
}

interface Missed {
  id: string;
  account_id: string;
  person_id: string | null;
  name: string | null;
  zone: string | null;
}

export async function runNoShowScan(
  db: Db,
  a: { ws: string; nowMs: number; founderZone: string },
): Promise<{ created: number; tasks: Array<{ taskId: string; slotsMs: [number, number] }> }> {
  // One transaction: find the missed meetings with no task yet and make each one's task and draft.
  // A re-run (or another tab) finds none left: the unique (kind, source_ref) holds the line too.
  const r = await db.writeOnce(`no_show_scan:${a.ws}:${a.nowMs}:${crypto.randomUUID()}`, async (tx) => {
    const missed = await tx.query<Missed>(
      `select m.id, m.account_id, m.person_id, p.name, p.time_zone as zone
         from meetings m left join people p on p.id = m.person_id
        where m.workspace_id = $1 and m.status = 'no_show'
          and not exists (select 1 from tasks t where t.kind = 'no_show_slots' and t.source_ref = m.id::text)
        order by m.starts_at`,
      [a.ws],
    );
    const out: Array<{ taskId: string; slotsMs: [number, number] }> = [];
    for (const m of missed.rows) {
      const zone = m.zone || a.founderZone;
      const slots = noShowSlots(a.nowMs, zone, a.founderZone);
      if (!slots) continue;
      let draftId: string | null = null;
      // A meeting with no person row gets the task only; the Owner writes to them by hand.
      if (m.person_id) {
        const firstName = (m.name ?? "there").trim().split(/\s+/)[0] || "there";
        const d = await tx.query<{ id: string }>(
          `insert into reply_drafts (workspace_id, reply_id, person_id, intent, action, decision, version, status, review)
           values ($1, null, $2, 'meeting_request', 'book', 'They missed the meeting: offer 2 new times', 1, 'draft', 'ok') returning id`,
          [a.ws, m.person_id],
        );
        draftId = d.rows[0].id;
        await tx.query("insert into message_bodies (workspace_id, reply_draft_id, version, subject, body, author) values ($1, $2, 1, $3, $4, 'agent')", [
          a.ws,
          draftId,
          "New time?",
          draftBody(firstName, slots.map((s) => proposedSlotLine(s, zone, !m.zone))),
        ]);
      }
      const t = await insertTaskOnce(tx, { ws: a.ws, kind: "no_show_slots", accountId: m.account_id, personId: m.person_id, dueMs: a.nowMs, sourceRef: m.id, draftId });
      await tx.query("select audit_append($1, $2, $3, $4, $5, $6::jsonb)", [a.ws, "job", null, "task.no_show.create", m.id, "{}"]);
      out.push({ taskId: t.id, slotsMs: slots });
    }
    return out;
  });
  const tasks = r.result ?? [];
  return { created: tasks.length, tasks };
}

export { ZONE_UNKNOWN };
