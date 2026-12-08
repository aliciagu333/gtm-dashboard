/**
 * Reading bounces at each reply check (GC-C3, F-S4-16, EM-02, EM-46, EM-48, D471). The Gmail
 * adapter searches Inbox and Spam for mailer-daemon and postmaster reports; each report is parsed
 * and classified by code (never by a model; the text is untrusted), matched to OUR send by its
 * Message-ID first, and recorded once per Gmail message. A report that matches no send becomes
 * an ops card for the Owner, never dropped. Reading the same message twice changes nothing.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import type { GmailAdapter } from "../mail/gmail";
import { parseBounce, classifyBounce, matchBounce } from "./classify";
import { recordBounceIn } from "./record";
import { runHealthCheck } from "../health/guard";

/** EM-46: the test DSN must arrive within 15 minutes, or bounce capture is reported bad. */
export const BOUNCE_CAPTURE_WINDOW_MS = 15 * 60_000;

/** Bounce reports after `afterMs`, Spam included (in:anywhere), from the daemon or a postmaster. */
export function bounceSearchQuery(afterMs: number): string {
  return `in:anywhere (from:mailer-daemon OR from:postmaster) after:${Math.floor(afterMs / 1000)}`;
}

export function bounceCaptureStatus(i: { testSentAtMs: number; dsnSeenAtMs: number | null; nowMs: number }): "ok" | "pending" | "bad" {
  if (i.dsnSeenAtMs !== null && i.dsnSeenAtMs >= i.testSentAtMs) return "ok";
  return i.nowMs - i.testSentAtMs >= BOUNCE_CAPTURE_WINDOW_MS ? "bad" : "pending";
}

export interface BounceMessage {
  id: string;
  raw: string;
  labelIds: string[];
}

export interface ReadBouncesResult {
  matched: number;
  carded: number;
  skipped: number;
}

type Outcome = "matched" | "carded" | "skipped";

async function candidateSends(tx: Pick<PgClient, "query">, ws: string, p: ReturnType<typeof parseBounce>) {
  const addrs = [p.originalRecipient, p.finalRecipient, ...p.failedRecipients].filter((x): x is string => !!x);
  const r = await tx.query<{ id: string; message_id: string; recipient: string }>(
    `select id, message_id, lower(btrim(recipient)) as recipient from sends
      where workspace_id = $1 and status in ('sent','send_unknown') and kind <> 'reply'
        and (message_id = $2 or lower(btrim(recipient)) = any($3::text[]))
      order by attempted_at desc nulls last, id
      limit 50`,
    [ws, p.originalMessageId ?? "", addrs],
  );
  return r.rows.map((s) => ({ id: s.id, messageId: s.message_id, to: s.recipient }));
}

/** Record each report once (idempotent per Gmail message id). */
export async function readBounces(db: Db, ws: string, i: { messages: readonly BounceMessage[]; nowMs: number }): Promise<ReadBouncesResult> {
  const out: ReadBouncesResult = { matched: 0, carded: 0, skipped: 0 };
  for (const m of i.messages) {
    const r = await db.writeOnce(`bounce:${m.id}`, async (tx): Promise<Outcome> => {
      const parsed = parseBounce(m.raw);
      const cls = classifyBounce(parsed);
      const match = matchBounce(parsed, await candidateSends(tx, ws, parsed));
      if (match.sendId) {
        const rec = await recordBounceIn(tx, ws, { sendId: match.sendId, kind: cls.kind, nowMs: i.nowMs });
        await tx.query("select audit_append($1, 'system', null, $2, $3, $4::jsonb)", [
          ws,
          rec ? "bounce.recorded" : "bounce.delayed",
          match.sendId,
          JSON.stringify({ kind: cls.kind, status: parsed.status, by: match.by, cancelledSteps: rec?.cancelledSteps ?? 0 }),
        ]);
        return "matched";
      }
      if (cls.kind === "delayed") {
        await tx.query("select audit_append($1, 'system', null, 'bounce.delayed', null, $2::jsonb)", [ws, JSON.stringify({ gmailMessageId: m.id, status: parsed.status })]);
        return "skipped";
      }
      // Unmatched: an ops card, never dropped. Only the code and the Gmail id are kept (no report text).
      await tx.query(
        "insert into notifications_outbox (workspace_id, type, channel, payload, safety) values ($1, 'bounce_unmatched', 'in_app', $2::jsonb, true)",
        [ws, JSON.stringify({ gmailMessageId: m.id, status: parsed.status, kind: cls.kind, spam: m.labelIds.includes("SPAM") })],
      );
      await tx.query("select audit_append($1, 'system', null, 'bounce.unmatched', null, $2::jsonb)", [ws, JSON.stringify({ gmailMessageId: m.id, status: parsed.status })]);
      return "carded";
    });
    out[r.applied && r.result ? r.result : "skipped"]++;
  }
  return out;
}

/** Rebuild a report from the adapter's parsed message: its headers, then its plain-text body. */
function asRaw(headers: Record<string, string>, body: string | undefined): string {
  const lines = Object.entries(headers).map(([k, v]) => `${k}: ${v}`);
  return [...lines, "", body ?? ""].join("\r\n");
}

/**
 * At each reply check: search Inbox and Spam since `afterMs`, read every report, then run the
 * mailbox's health check so a crossed threshold pauses sending at once (GC-E1).
 */
export async function readBouncesFromGmail(
  db: Db,
  ws: string,
  i: { gmail: GmailAdapter; mailboxId: string; afterMs: number; nowMs: number },
): Promise<{ ok: true; result: ReadBouncesResult } | { ok: false; message: string }> {
  const found = await i.gmail.search(bounceSearchQuery(i.afterMs));
  if (!found.ok) return { ok: false, message: found.message };
  const messages: BounceMessage[] = [];
  for (const ref of found.data) {
    const g = await i.gmail.getMessage(ref.id, "full");
    if (!g.ok) return { ok: false, message: g.message };
    messages.push({ id: g.data.id, raw: asRaw(g.data.headers, g.data.bodyText), labelIds: g.data.labelIds });
  }
  const result = await readBounces(db, ws, { messages, nowMs: i.nowMs });
  await runHealthCheck(db, ws, { mailboxId: i.mailboxId, nowMs: i.nowMs });
  return { ok: true, result };
}
