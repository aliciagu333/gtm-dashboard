/**
 * BP-09 (UI-10, EM-16, DB-35): the content hash an approval is bound to. The database worker
 * computes it from the stored sequence (never from anything the client sends): for every step in
 * order, its number, channel, recipients, subject and body. Each field is a separate JSON array
 * element, so moving a character between fields or swapping steps changes the hash.
 */
import type { PgClient } from "../db/client";

export interface HashStep {
  stepNo: number;
  channel: "email" | "linkedin";
  to: string[];
  subject: string;
  body: string;
}

export interface HashParts {
  steps: HashStep[];
}

const HEX = (buf: ArrayBuffer): string => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** SHA-256 over a canonical JSON array of the steps, in the order given. */
export async function sequenceContentHash(parts: HashParts): Promise<string> {
  const canon = JSON.stringify(parts.steps.map((s) => [s.stepNo, s.channel, [...s.to], s.subject, s.body]));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canon));
  return HEX(digest);
}

export type HashCheck = { ok: true } | { ok: false; code: "APPROVAL_HASH_MISMATCH" };

export async function checkApprovalHash(input: { approvedHash: string; parts: HashParts }): Promise<HashCheck> {
  return (await sequenceContentHash(input.parts)) === input.approvedHash ? { ok: true } : { ok: false, code: "APPROVAL_HASH_MISMATCH" };
}

interface StepRow {
  step_no: number;
  channel: string;
  email: string | null;
  subject: string | null;
  body: string | null;
}

/** The stored sequence as the Owner sees it: each step's newest body and its recipient. */
export async function storedSequenceParts(db: Pick<PgClient, "query">, sequenceId: string): Promise<HashParts> {
  const r = await db.query<StepRow>(
    `select st.step_no, st.channel, p.email, b.subject, b.body
       from sequence_steps st
       left join people p on p.id = st.person_id
       left join lateral (select subject, body from message_bodies m where m.step_id = st.id
                           order by m.version desc, m.created_at desc, m.id desc limit 1) b on true
      where st.sequence_id = $1
      order by st.step_no, st.id`,
    [sequenceId],
  );
  return {
    steps: r.rows.map((x) => ({
      stepNo: Number(x.step_no),
      channel: x.channel === "email" ? "email" : "linkedin",
      to: x.email ? [x.email] : [],
      subject: x.subject ?? "",
      body: x.body ?? "",
    })),
  };
}

export async function storedSequenceHash(db: Pick<PgClient, "query">, sequenceId: string): Promise<string> {
  return sequenceContentHash(await storedSequenceParts(db, sequenceId));
}

export type StillValid = { ok: true } | { ok: false; code: "APPROVAL_HASH_MISMATCH" | "APPROVAL_VOIDED" };

/** canSend's approval half (BP-12a reads it): a live approval whose hash equals the content now stored. */
export async function approvalStillValid(db: Pick<PgClient, "query">, sequenceId: string): Promise<StillValid> {
  const a = await db.query<{ content_hash: string }>(
    "select content_hash from approvals where subject_type = 'sequence' and subject_id = $1 and undone_at is null",
    [sequenceId],
  );
  if (a.rows.length === 0) return { ok: false, code: "APPROVAL_VOIDED" };
  return checkApprovalHash({ approvedHash: a.rows[0].content_hash, parts: await storedSequenceParts(db, sequenceId) });
}
