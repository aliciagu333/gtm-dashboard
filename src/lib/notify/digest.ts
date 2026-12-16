/**
 * The daily digest (F-S9-04, D563, DB-66): one summary of counts per type (never a body) at the
 * founder's chosen local time in their IANA zone, DST-safe. It shows when the app is open at that
 * time, or at the next open after it, once.
 */
import type { Db } from "../db/open";
import { partsInZone, wallToEpoch } from "../jobs/schedule";
import { readNotifPrefs, lastDigestShown, setLastDigestShown } from "./prefs";

const DAY_MS = 86_400_000;

function dueOnLocalDay(p: { digestTime: string; tz: string }, dayMs: number, addDays: number): number {
  const d = partsInZone(dayMs, p.tz);
  const [h, mi] = p.digestTime.split(":").map(Number);
  return wallToEpoch(d.y, d.mo, d.d + addDays, h, mi, p.tz);
}

/** The next local digest time at or after nowMs. */
export function nextDigestAt(p: { digestTime: string; tz: string }, nowMs: number): number {
  const today = dueOnLocalDay(p, nowMs, 0);
  return today >= nowMs ? today : dueOnLocalDay(p, nowMs, 1);
}

/** The latest local digest time at or before nowMs. */
function lastDigestAt(p: { digestTime: string; tz: string }, nowMs: number): { at: number; today: boolean } {
  const today = dueOnLocalDay(p, nowMs, 0);
  return today <= nowMs ? { at: today, today: true } : { at: dueOnLocalDay(p, nowMs, -1), today: false };
}

const LABELS: Record<string, string> = {
  positive_reply: "positive replies",
  meeting_booked_or_changed: "meetings booked or changed",
  meeting_in_2h: "meetings coming up",
  opt_out: "opt-outs",
  send_failure: "emails that didn't send",
  bounce_spike: "bounce warnings",
  research_finished: "research finished",
  weekly_lessons: "weekly lessons",
  approval_done: "approvals done",
  followed_signal: "new signals on accounts you follow",
};
const label = (t: string) => LABELS[t] ?? t.replace(/_/g, " ");

export async function buildDigest(db: Db, ws: string, w: { sinceMs: number; untilMs: number }): Promise<{ counts: Record<string, number>; text: string }> {
  const r = await db.query<{ type: string; n: number }>(
    `select type, count(*)::int as n from notifications_outbox
      where workspace_id = $1 and channel = 'in_app' and type <> 'digest'
        and created_at >= to_timestamp($2::double precision / 1000) and created_at < to_timestamp($3::double precision / 1000)
      group by type order by type`,
    [ws, w.sinceMs, w.untilMs],
  );
  const counts: Record<string, number> = {};
  for (const x of r.rows) counts[x.type] = Number(x.n);
  const parts = Object.entries(counts).map(([t, n]) => `${n} ${label(t)}`);
  const text = parts.length ? `Since your last digest: ${parts.join(", ")}.` : "Nothing new since your last digest.";
  return { counts, text };
}

/** The digest that is due and not yet shown, or null. */
export async function digestToShow(db: Db, ws: string, o: { nowMs: number }): Promise<{ dueAtMs: number; counts: Record<string, number>; text: string } | null> {
  const prefs = await readNotifPrefs(db, ws);
  if (!prefs) return null;
  const shown = await lastDigestShown(db, ws);
  const last = lastDigestAt(prefs, o.nowMs);
  // Today's digest once its time has passed; an earlier missed one only after a first digest was seen.
  if (shown !== null ? last.at <= shown : !last.today) return null;
  const d = await buildDigest(db, ws, { sinceMs: shown ?? last.at - DAY_MS, untilMs: o.nowMs + 1 });
  return { dueAtMs: last.at, ...d };
}

export async function markDigestShown(db: Db, ws: string, o: { dueAtMs: number }): Promise<void> {
  await setLastDigestShown(db, ws, o.dueAtMs);
}

/** The founder's own Gmail, as BP-09's email-to-self sender takes it (raw = RFC 822, base64url). */
export interface SelfMailer {
  send(msg: { to: string; raw: string }): Promise<unknown>;
}

const b64url = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

/**
 * Emails the digest to the signed-in founder's own address (D116 as amended by D118), only when
 * "Also email me" is on. Refuses any other address and any address of a person in `people`.
 * Counts only, never a body (AI-37). Writes no `sends` row: this is not prospect mail.
 */
export async function emailDigest(
  db: Db,
  o: { ws: string; signedInEmail: string; to: string; gmail: SelfMailer; nowMs: number },
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const prefs = await readNotifPrefs(db, o.ws);
  if (!prefs?.alsoEmailMe) return { ok: false, reason: "email_off" };
  const me = o.signedInEmail.trim().toLowerCase();
  const to = o.to.trim().toLowerCase();
  if (!me || to !== me) return { ok: false, reason: "not_founder" };
  const prospect = await db.query("select 1 from people where lower(email) = $1 limit 1", [to]);
  if (prospect.rows.length) return { ok: false, reason: "not_founder" };
  const d = await buildDigest(db, o.ws, { sinceMs: o.nowMs - DAY_MS, untilMs: o.nowMs });
  const raw = [`To: ${to}`, "Subject: Your daily summary", "Content-Type: text/plain; charset=UTF-8", "", d.text].join("\r\n");
  await o.gmail.send({ to, raw: b64url(raw) });
  return { ok: true };
}
