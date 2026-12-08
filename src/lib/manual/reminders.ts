/**
 * JOB-41: a manual email that was copied but never marked sent is never assumed sent. After
 * 48 hours it shows as a reminder ("Did you send this?"), and nothing is ever sent for it
 * automatically: the app has no send path for a manual step.
 *
 * The copy time is stored when "Copy email" runs (settings_local `manual_copied_at:<stepId>`,
 * written by copyEmail with the action's own clock) until a step column for it exists.
 */
import type { PgClient } from "../db/client";

export const MANUAL_CONFIRM_AFTER_MS = 48 * 60 * 60 * 1000;

export const manualCopiedSetting = (stepId: string) => `manual_copied_at:${stepId}`;

export interface UnconfirmedManual {
  stepId: string;
  copiedAtMs: number;
}

/** Copied ("pasted") manual emails not marked sent 48 h or more after they were copied, oldest first. */
export async function unconfirmedManual(db: Pick<PgClient, "query">, a: { ws: string; nowMs: number }): Promise<UnconfirmedManual[]> {
  const r = await db.query<{ step_id: string; copied_ms: unknown }>(
    `select st.id as step_id, (sl.value #>> '{}')::float8 as copied_ms
       from sequence_steps st
       join settings_local sl on sl.name = 'manual_copied_at:' || st.id::text
      where st.workspace_id = $1 and st.status = 'pasted' and st.channel = 'email'
        and jsonb_typeof(sl.value) = 'number'`,
    [a.ws],
  );
  return r.rows
    .map((x) => ({ stepId: x.step_id, copiedAtMs: Number(x.copied_ms) }))
    .filter((x) => Number.isFinite(x.copiedAtMs) && a.nowMs - x.copiedAtMs >= MANUAL_CONFIRM_AFTER_MS)
    .sort((x, y) => x.copiedAtMs - y.copiedAtMs);
}
