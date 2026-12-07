/**
 * Public-signal store (F-S2-11, D161; DATA_MODEL §3b).
 *
 * A gathered page is already a `sources` row (BP-03b). Saving a signal marks that row with its
 * signal, the QX input kind, its date and the injection flag, in one write through the write
 * wrapper. Only when the page is not suspected of injection does each QX fact become an
 * evidence claim through BP-03b's storeClaim (which re-checks the quote on the stored snapshot).
 * A suspected page keeps its flag and signal but adds no evidence (SEC-46).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import type { QxFact, QxInputKind } from "../contracts/qx";
import { storeClaim } from "../research/store";
import type { SignalKind } from "./gather";

export interface SaveSignalArgs {
  sourceId: string;
  url: string;
  signal: SignalKind;
  kind: QxInputKind;
  /** YYYY-MM-DD. */
  publishedAt: string;
  injectionSuspected: boolean;
  facts: readonly QxFact[];
  /** What the claims are about: the target company's domain. */
  subject: string;
}

export interface SaveSignalResult {
  /** Evidence claims stored for this signal (0 when injection is suspected). */
  claims: number;
  /** Set when the write could not be applied (for example, browser storage is full). */
  error?: string;
}

export interface SignalStore {
  save(args: SaveSignalArgs): Promise<SaveSignalResult>;
}

/** "amount_sold_text" + "$12,000,000" -> "amount sold text: $12,000,000". */
function claimTextOf(fact: QxFact): string {
  return `${fact.field.replace(/_/g, " ")}: ${fact.value}`;
}

export function createSignalStore(db: Db, ws: string): SignalStore {
  return {
    async save(args: SaveSignalArgs): Promise<SaveSignalResult> {
      const written = await db.safeWrite(`signal:${args.sourceId}`, async (tx: PgClient) => {
        await tx.query(
          `update sources
              set signal = $1, injection_suspected = $2, kind = $3, published_at = $4::timestamptz
            where id = $5 and workspace_id = $6`,
          [args.signal, args.injectionSuspected, args.kind, args.publishedAt, args.sourceId, ws],
        );
      });
      if (!written.ok) return { claims: 0, error: written.message };
      if (args.injectionSuspected) return { claims: 0 };

      let claims = 0;
      for (const fact of args.facts) {
        const r = await storeClaim(db, {
          ws,
          url: args.url,
          subject: args.subject,
          claimText: claimTextOf(fact),
          quote: fact.quote,
          statedOrInferred: "stated",
          field: fact.field,
        });
        if (r.ok) claims++;
      }
      return { claims };
    },
  };
}
