/**
 * Learning e2e fixtures (client-only, BP-19). Runs only when Playwright set window.__GTM_E2E__
 * (never in normal use), after the stage seed. Every write goes through writeOnce with a fixed
 * id, so a reload is a no-op.
 *  - last_week: one change (bucket first_email_length, 3 meetings from 60 accounts vs 1 from 58,
 *    Directional) running at canary 20%, plus 2 proposed lessons.
 *  - rule_prompt: the seed rule "Change segment or angle, not wording" (200 accounts, 3 meetings),
 *    judgment-based threshold ("our estimate"), waiting for the founder.
 */
import type { Db } from "@/lib/db/open";
import type { E2EConfig } from "./fakes-bridge";

const WEEK = `to_char(now() - interval '7 days', 'IYYY') || '-W' || to_char(now() - interval '7 days', 'IW')`;
const START = `date_trunc('week', now()) - interval '7 days'`;
const END = `date_trunc('week', now())`;

const INSERT = `insert into lessons (workspace_id, week, kind, metric, n, events, baseline_n, baseline_events,
    period_start, period_end, verdict, is_judgment, bucket, change, rule_key, proposed_by, status)
  values ($1, ${WEEK}, $2, $3, $4, $5, $6, $7, ${START}, ${END}, $8, $9, $10, $11::jsonb, $12, $13, $14)
  returning id::text as id`;

export async function seedLearningForE2E(db: Db, ws: string, cfg: E2EConfig): Promise<void> {
  if (cfg.learning === "last_week") {
    await db.writeOnce(`e2e.learning.last_week:${ws}`, async (tx) => {
      const change = await tx.query<{ id: string }>(INSERT, [
        ws, "change", "meetings_per_100", 60, 3, 58, 1, "directional", false, "first_email_length",
        JSON.stringify({ field: "first_email_length", from: "long", to: "short" }), null, "agent:learning", "canary",
      ]);
      await tx.query(
        "insert into learning_canaries (workspace_id, change_id, bucket, share, approved_by) values ($1, $2, 'first_email_length', 0.2, 'owner')",
        [ws, change.rows[0].id],
      );
      await tx.query(INSERT, [
        ws, "lesson", "positive_reply", 48, 6, 50, 2, "directional", false, "opening_line",
        JSON.stringify({ field: "opening_line", from: "question", to: "observation" }), null, "agent:learning", "proposed",
      ]);
      await tx.query(INSERT, [
        ws, "lesson", "commitment", 30, 4, 28, 1, "directional", true, "call_to_action",
        JSON.stringify({ field: "call_to_action", from: "meeting", to: "reply" }), null, "agent:learning", "proposed",
      ]);
    });
  } else if (cfg.learning === "rule_prompt") {
    await db.writeOnce(`e2e.learning.rule_prompt:${ws}`, async (tx) => {
      await tx.query(INSERT, [ws, "rule_prompt", "meetings_per_100", 200, 3, null, null, "directional", true, null, null, "seed_low_meetings", "agent:rules", "proposed"]);
    });
  }
}
