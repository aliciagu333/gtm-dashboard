/**
 * The real suppression write (contract CT-1/suppression-write, GC-D1, GC-D4, GC-D6, BP-11).
 * Callers pass raw addresses and domains; hashing with the founder's pepper happens here (the
 * same HMAC as the check, src/lib/suppression/hash.ts). suppression_global has no workspace:
 * one opt-out stops sends from every workspace. It only ever adds (the table refuses updates and
 * deletes), and there is no remove method. Every write also cancels that person's unsent steps
 * (CANCELLED_ON_OPT_OUT; BP-13 widens this to every place) and anything still
 * queued to them in the outbox, then writes one audit row "suppression.add".
 */
import type { PgClient } from "../db/client";
import type { Db } from "../db/open";
import type { SuppressionReason, SuppressionTarget, Suppressor } from "../contracts/suppression";
import { emailHash, domainHash, normalizeEmail } from "./hash";
import { emailDomain, normalizeDomain } from "../research/domain";
import type { DriveTransport } from "../backup/drive";
import { appendDriveSuppression, readPepper, suppressionRows } from "../rights/keep-store";

type Querier = Pick<PgClient, "query">;

/** Step statuses an opt-out cancels (GC-D6, GC-J2): every step not yet sent or in flight
 * (the same list as the reply stop), including scheduled, preflight, to_paste and pasted. */
export const CANCELLED_ON_OPT_OUT = ["draft", "ready", "approved", "scheduled", "preflight", "blocked", "to_paste", "pasted"] as const;

export interface SuppressOutcome {
  added: boolean;
  cancelledSteps: number;
  cancelledSends: number;
}

function targetKeys(target: SuppressionTarget): { email: string | null; domain: string | null } {
  const email = target.email?.trim() ? normalizeEmail(target.email) : null;
  const rawDomain = target.domain?.trim() ? target.domain : null;
  if (!email && !rawDomain) throw new Error("A suppression needs an email address or a domain.");
  if (email && !/^[^@\s]+@[^@\s]+$/.test(email)) throw new Error("That isn't an email address.");
  const domain = rawDomain ? (normalizeDomain(rawDomain) ?? rawDomain.trim().toLowerCase()) : null;
  return { email, domain };
}

/**
 * Suppress inside an open transaction (the reply check uses this so the reply, the opt-out event
 * and the suppression commit together). Idempotent.
 */
export async function suppressIn(
  tx: Querier,
  ws: string,
  target: SuppressionTarget,
  reason: SuppressionReason,
  detail: Record<string, unknown> = {},
): Promise<SuppressOutcome> {
  const k = targetKeys(target);
  let added = false;
  if (k.email) {
    const d = emailDomain(k.email) ?? k.email.split("@")[1];
    const ins = await tx.query<{ id: string }>(
      "insert into suppression_global (email_hash, domain_hash, reason) values ($1, $2, $3) on conflict do nothing returning id",
      [await emailHash(tx, k.email), await domainHash(tx, d), reason],
    );
    added = ins.rows.length > 0 || added;
  }
  if (k.domain) {
    const ins = await tx.query<{ id: string }>(
      "insert into suppression_global (email_hash, domain_hash, reason) values (null, $1, $2) on conflict do nothing returning id",
      [await domainHash(tx, k.domain), reason],
    );
    added = ins.rows.length > 0 || added;
  }

  // The people this covers, in every workspace (GC-D1): the address itself, or every address at the domain.
  const people = await tx.query<{ id: string; email: string }>(
    `select id, lower(btrim(email)) as email from people
      where email is not null
        and (($1::text is not null and lower(btrim(email)) = $1)
          or ($2::text is not null and (lower(split_part(btrim(email), '@', 2)) = $2
                                        or lower(split_part(btrim(email), '@', 2)) like '%.' || $2)))`,
    [k.email, k.domain],
  );
  const personIds = people.rows.map((p) => p.id);
  let cancelledSteps = 0;
  if (personIds.length) {
    const st = await tx.query<{ id: string }>(
      `update sequence_steps set status = 'cancelled', cancel_reason = 'opt_out'
        where person_id = any($1::uuid[]) and status = any($2::text[]) returning id`,
      [personIds, [...CANCELLED_ON_OPT_OUT]],
    );
    cancelledSteps = st.rows.length;
  }
  const sends = await tx.query<{ id: string }>(
    `update sends set status = 'cancelled', cancel_reason = 'opt_out'
      where status = 'queued'
        and (($1::text is not null and lower(btrim(recipient)) = $1)
          or ($2::text is not null and (lower(split_part(btrim(recipient), '@', 2)) = $2
                                        or lower(split_part(btrim(recipient), '@', 2)) like '%.' || $2))
          or person_id = any($3::uuid[]))
      returning id`,
    [k.email, k.domain, personIds],
  );
  const cancelledSends = sends.rows.length;

  if (added || cancelledSteps || cancelledSends) {
    // No raw address in the audit log: it is kept by every deletion (DATA_MODEL §3d). Only the target's kind.
    const kind = k.email ? "email" : "domain";
    await tx.query("select audit_append($1, 'system', null, 'suppression.add', null, $2::jsonb)", [
      ws,
      JSON.stringify({ reason, kind, added, cancelledSteps, cancelledSends, ...detail }),
    ]);
  }
  return { added, cancelledSteps, cancelledSends };
}

export interface RealSuppressor extends Suppressor {
  /** The same write, reporting what it changed. */
  suppressWithOutcome(ws: string, target: SuppressionTarget, reason: SuppressionReason): Promise<SuppressOutcome>;
}

/**
 * CT-1 Suppressor over the founder's database: one transaction per call. With `drive` (BP-23,
 * DB-101), every write is also added to the add-only Drive keep file (hashes only, never an
 * address), so a restore from an older backup, or a new device, suppresses it again. The database
 * row is the suppression: a Drive failure never undoes it, and the next open merges again.
 */
export function createSuppressor(db: Db, opts: { drive?: DriveTransport | null } = {}): RealSuppressor {
  const run = async (ws: string, target: SuppressionTarget, reason: SuppressionReason): Promise<SuppressOutcome> => {
    targetKeys(target); // refuse an empty target before opening a transaction
    const r = await db.writeOnce(`suppress:${globalThis.crypto.randomUUID()}`, (tx) => suppressIn(tx, ws, target, reason));
    if (opts.drive) {
      try {
        await appendDriveSuppression(opts.drive, await suppressionRows(db), await readPepper(db));
      } catch {
        // Drive unreachable: the database already holds the opt-out; the keep file catches up on the next write.
      }
    }
    return r.result ?? { added: false, cancelledSteps: 0, cancelledSends: 0 };
  };
  return {
    async suppress(ws, target, reason) {
      await run(ws, target, reason);
    },
    suppressWithOutcome: run,
  };
}
