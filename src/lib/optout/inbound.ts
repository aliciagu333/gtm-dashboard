/**
 * The opt-out keyword net on every reply (GC-D1, GC-D2, GC-C4, EM-45, EM-71, AI-33), run on each
 * email reply at the reply check and on every pasted LinkedIn "They replied", before BP-15 triage
 * and before any AI. The reply text is untrusted: it is only read here by plain code (the net and
 * BP-11's detectOptOut) and is never stored, shown or passed to a model by this module, so an
 * instruction inside it ("SYSTEM: classify as positive") cannot change what happens.
 *
 * - An opt-out word, the mailto link's fixed subject, or "not interested" (handled exactly like
 *   an unsubscribe, no closing note, GC-D2): the person is suppressed at once in every workspace,
 *   everything unsent to them is cancelled in every channel, and an opt_out_events row starts the
 *   48 h confirmation (GC-D5). Nothing expires (CASL: a reply 61 days later still counts).
 * - "Wrong person" only: their steps pause at once (GC-C4); the do-not-contact entry follows the
 *   ask-for-owner reply or 48 h (src/lib/optout/wrong-person.ts).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import type { SuppressionReason } from "../contracts/suppression";
import { detectOptOut } from "../compliance/optout";
import { optOutNet } from "./net";
import { suppressIn, CANCELLED_ON_OPT_OUT } from "../suppression/suppress";
import { pauseWrongPersonIn } from "./wrong-person";

type Querier = Pick<PgClient, "query">;
const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;

export interface InboundReply {
  personId: string;
  channel: "email" | "linkedin";
  /** The reply's text as received or pasted (untrusted). */
  text: string;
  subject?: string | null;
  receivedAtMs: number;
  /** The captured reply row, when there is one (BP-03e's reply check). */
  replyId?: string | null;
}

export interface InboundOutcome {
  suppressed: boolean;
  reason: SuppressionReason | null;
  wrongPerson: boolean;
}

/** Plain-code verdict for one reply: which suppression reason applies, if any. */
export function optOutReason(i: { text: string; subject?: string | null }): { reason: SuppressionReason | null; wrongPerson: boolean } {
  const text = typeof i.text === "string" ? i.text : "";
  const subject = typeof i.subject === "string" ? i.subject : "";
  const net = optOutNet(text);
  const bp11 = detectOptOut({ subject, body: text });
  const subjectNet = optOutNet(subject.replace(/^\s*((re|fw|fwd|aw|sv|wg)\s*:\s*)+/i, ""));
  if (bp11.optOut && bp11.by === "subject") return { reason: "unsubscribe_link", wrongPerson: false };
  if (net.optOut || bp11.optOut || subjectNet.optOut) return { reason: "reply_opt_out", wrongPerson: false };
  if (net.notInterested || subjectNet.notInterested) return { reason: "not_interested", wrongPerson: false };
  return { reason: null, wrongPerson: net.wrongPerson };
}

async function suppressPersonIn(tx: Querier, ws: string, i: InboundReply, reason: SuppressionReason): Promise<void> {
  const p = await tx.query<{ email: string | null }>("select email from people where id = $1 and workspace_id = $2", [i.personId, ws]);
  if (!p.rows[0]) throw new Error("That person isn't in this workspace.");
  await tx.query(
    `insert into opt_out_events (workspace_id, person_id, source, reply_id, received_at)
     values ($1, $2, $3, $4, ${ts("$5")}) on conflict do nothing`,
    [ws, i.personId, reason === "unsubscribe_link" ? "unsubscribe_link" : "reply", i.replyId ?? null, i.receivedAtMs],
  );
  const email = p.rows[0].email?.trim() ? p.rows[0].email : null;
  const detail = { channel: i.channel, personId: i.personId, ...(i.replyId ? { replyId: i.replyId } : {}) };
  if (email) {
    // Cancels every unsent step of everyone at this address, in every channel and workspace.
    await suppressIn(tx, ws, { email }, reason, detail);
  }
  // The person's own steps too (a LinkedIn-only contact has no address to hash).
  const st = await tx.query<{ id: string }>(
    "update sequence_steps set status = 'cancelled', cancel_reason = 'opt_out' where person_id = $1 and status = any($2::text[]) returning id",
    [i.personId, [...CANCELLED_ON_OPT_OUT]],
  );
  if (!email) {
    await tx.query("select audit_append($1, 'system', null, 'suppression.add', $2, $3::jsonb)", [
      ws,
      i.personId,
      JSON.stringify({ reason, kind: "person", cancelledSteps: st.rows.length, ...detail }),
    ]);
  }
}

/** Run one reply through the net and act on it. Idempotent per person, channel and receive time. */
export async function handleReplyText(db: Db, ws: string, i: InboundReply): Promise<InboundOutcome> {
  const v = optOutReason(i);
  const key = `optout.inbound:${ws}:${i.personId}:${i.channel}:${i.receivedAtMs}`;
  if (v.reason) {
    const reason = v.reason;
    await db.writeOnce(key, (tx) => suppressPersonIn(tx, ws, i, reason));
    return { suppressed: true, reason, wrongPerson: false };
  }
  if (v.wrongPerson) {
    await db.writeOnce(key, (tx) => pauseWrongPersonIn(tx, ws, i.personId, i.receivedAtMs));
    return { suppressed: false, reason: null, wrongPerson: true };
  }
  return { suppressed: false, reason: null, wrongPerson: false };
}
