/**
 * Contract CT-W/deals-read, real (BP-17, D203): the deals BP-17 creates when an outcome is confirmed
 * as qualified (D520). Read by BP-18 (board, slip flags), BP-19 and BP-27.
 */
import type { PgClient } from "@/lib/db/client";
import type { DealView, DealsReader } from "@/lib/contracts/deals";
import type { DealStage } from "@/lib/contracts/enums";
import { isoAt } from "@/lib/clock";

interface Row {
  id: string;
  account_id: string;
  stage: DealStage;
  close_date: string | null;
  close_date_changes: number;
  lost_reason: string | null;
  activity_ms: number | null;
}

const SELECT = `select id, account_id, stage, close_date::text, close_date_changes, lost_reason,
  (extract(epoch from last_activity_at) * 1000)::bigint as activity_ms from deals`;

function view(r: Row): DealView {
  return {
    dealId: r.id,
    accountId: r.account_id,
    stage: r.stage,
    closeDate: r.close_date,
    closeDateChanges: Number(r.close_date_changes),
    lostReason: r.lost_reason,
    lastActivityAt: r.activity_ms === null ? null : isoAt(Number(r.activity_ms)),
  };
}

export function createDealsReader(db: Pick<PgClient, "query">): DealsReader {
  return {
    async open(ws) {
      const r = await db.query<Row>(`${SELECT} where workspace_id = $1 and stage not in ('won','lost') order by created_at, id`, [ws]);
      return r.rows.map(view);
    },
    async forAccount(ws, accountId) {
      const r = await db.query<Row>(`${SELECT} where workspace_id = $1 and account_id = $2 order by created_at, id`, [ws, accountId]);
      return r.rows.map(view);
    },
  };
}
