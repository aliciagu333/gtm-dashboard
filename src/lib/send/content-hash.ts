/**
 * The content hash of a sequence as it is stored now (GC-A2, EM-16, UI-10). canSend compares it
 * with the hash the approval was made on (contract CT-W/approvals-read): any change to a
 * subject, a body or a recipient after approval makes them differ, so the step is held.
 *
 * Input shape is BP-09's `sequenceContentHash` parts ({ steps: [{ stepNo, channel, to, subject,
 * body }] }, hex SHA-256). When BP-09 merges, its `sendStoredSequenceHash` (src/lib/approval/hash.ts)
 * is the one definition and this file delegates to it, so approval and gate never disagree.
 * Imports are relative (tsx under tests/db has no `@/` alias).
 */
import type { PgClient } from "../db/client";

type Reader = Pick<PgClient, "query">;

export interface SequenceHashParts {
  steps: Array<{
    stepNo: number;
    channel: string;
    to: string[];
    subject: string;
    body: string;
  }>;
}

async function sha256Hex(text: string): Promise<string> {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Hex SHA-256 over the canonical JSON of the parts (key order fixed, steps by step number). */
export async function hashSequenceParts(parts: SequenceHashParts): Promise<string> {
  const steps = [...parts.steps]
    .sort((a, b) => a.stepNo - b.stepNo)
    .map((s) => ({
      stepNo: s.stepNo,
      channel: s.channel,
      to: [...s.to],
      subject: s.subject,
      body: s.body,
    }));
  return sha256Hex(JSON.stringify({ steps }));
}

/** The parts as stored now (latest body version per step), or null when the sequence is missing. */
export async function sendStoredSequenceParts(db: Reader, sequenceId: string): Promise<SequenceHashParts | null> {
  const seq = await db.query<{ id: string }>("select id from sequences where id = $1", [sequenceId]);
  if (seq.rows.length === 0) return null;
  const r = await db.query<{
    step_no: number;
    channel: string;
    email: string | null;
    subject: string | null;
    body: string | null;
  }>(
    `select st.step_no, st.channel, p.email,
            mb.subject, mb.body
       from sequence_steps st
       left join people p on p.id = st.person_id
       left join lateral (
         select subject, body from message_bodies m
          where m.step_id = st.id
          order by m.version desc, m.created_at desc, m.id desc limit 1
       ) mb on true
      where st.sequence_id = $1
      order by st.step_no`,
    [sequenceId],
  );
  return {
    steps: r.rows.map((x) => ({
      stepNo: Number(x.step_no),
      channel: x.channel,
      to: x.email ? [x.email] : [],
      subject: x.subject ?? "",
      body: x.body ?? "",
    })),
  };
}

/** The hash of the sequence's stored content now, or null when it can't be read. */
export async function sendStoredSequenceHash(db: Reader, sequenceId: string): Promise<string | null> {
  const parts = await sendStoredSequenceParts(db, sequenceId);
  return parts ? hashSequenceParts(parts) : null;
}
