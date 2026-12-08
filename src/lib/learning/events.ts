/**
 * The real append-only learning log (contract CT-W/events-append, home BP-06; LEARNING §1).
 * Writes go to `events`, whose trigger refuses every UPDATE and DELETE except erase_person()
 * (migration 0016). Append and read only: no update, no delete.
 */
import type { PgClient } from "../db/client";
import { EVENT_TYPES, type EventLog, type EventType, type LearningEvent, type StoredEvent } from "../contracts/events";

type Q = Pick<PgClient, "query">;

interface Row {
  id: string;
  seq: number | string;
  type: EventType;
  account_id: string | null;
  person_id: string | null;
  segment_id: string | null;
  stage: string | null;
  variant_id: string | null;
  actor_kind: LearningEvent["actor"];
  payload: Record<string, string | number | boolean | null>;
  at_iso: string;
}

export function createEventLog(db: Q): EventLog {
  return {
    async append(ws, e) {
      if (!(EVENT_TYPES as readonly string[]).includes(e.type)) throw new Error(`unknown event type: ${String(e.type)}`);
      const r = await db.query<{ id: string }>(
        `insert into events (workspace_id, type, account_id, person_id, segment_id, stage, variant_id, actor_kind, payload, source, at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, 'app', $10) returning id`,
        [ws, e.type, e.accountId, e.personId, e.segmentId ?? null, e.stage ?? null, e.variant ?? null, e.actor, JSON.stringify(e.data ?? {}), e.occurredAt],
      );
      return { id: r.rows[0].id };
    },
    async list(ws, filter) {
      const params: unknown[] = [ws];
      let where = "workspace_id = $1";
      if (filter?.types) {
        params.push([...filter.types]);
        where += ` and type = any($${params.length}::text[])`;
      }
      if (filter?.accountId) {
        params.push(filter.accountId);
        where += ` and account_id::text = $${params.length}`;
      }
      const r = await db.query<Row>(
        `select id, seq, type, account_id, person_id, segment_id, stage, variant_id, actor_kind, payload,
                to_char(at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at_iso
           from events where ${where} order by seq`,
        params,
      );
      return r.rows.map(
        (x): StoredEvent => ({
          id: x.id,
          seq: Number(x.seq),
          type: x.type,
          accountId: x.account_id,
          personId: x.person_id,
          segmentId: x.segment_id,
          stage: x.stage,
          variant: x.variant_id,
          actor: x.actor_kind,
          data: { ...x.payload },
          occurredAt: x.at_iso,
        }),
      );
    },
  };
}
