/**
 * Scheduled-job heartbeats and the health line (BP-03d, bug JOB-43). Every scheduled job writes
 * a heartbeat with its period when it runs. The health line reads them: within one period the
 * job is Ready; past one period it is Stalled (a warning); past twice its period it is
 * Stopped. The watchdog writes one masked alert row (diagnostics `job_stopped`) per stopped
 * episode; a new heartbeat ends the episode. Until BP-23 adds email-to-self, the in-app health
 * line on Settings is the notification (D168).
 */
import type { Db } from "../db/open";
import { recordDiagnostic } from "../db/diagnostics";
import { maskLogEntry } from "../ai/log";

export type HealthState = "ok" | "stalled" | "stopped";

export interface HealthItem {
  kind: string;
  state: HealthState;
  periodMs: number;
  lastBeatMs: number;
  /** Plain words for the screen, e.g. "Reply check: Stopped. Last ran 11 minutes ago." */
  label: string;
}

const STATE_WORD: Record<HealthState, "Ready" | "Stalled" | "Stopped"> = { ok: "Ready", stalled: "Stalled", stopped: "Stopped" };
export function healthWord(state: HealthState): "Ready" | "Stalled" | "Stopped" {
  return STATE_WORD[state];
}

export function healthState(ageMs: number, periodMs: number): HealthState {
  if (ageMs > 2 * periodMs) return "stopped";
  if (ageMs > periodMs) return "stalled";
  return "ok";
}

function kindName(kind: string): string {
  const words = kind.replace(/[_-]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function ago(ms: number): string {
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"} ago`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.floor(h / 24);
  return `${d} days ago`;
}

/** Record that a scheduled job ran now. A new beat also ends any stopped episode. */
export async function beat(db: Db, args: { ws: string; kind: string; periodMs: number; nowMs: number }): Promise<void> {
  await db.writeInfra(`heartbeat:${args.ws}:${args.kind}:${crypto.randomUUID()}`, async (tx) => {
    await tx.query(
      `insert into scheduled_heartbeats (workspace_id, kind, period_ms, last_beat_at, alerted_at)
         values ($1, $2, $3, to_timestamp($4 / 1000.0), null)
       on conflict (workspace_id, kind)
         do update set period_ms = excluded.period_ms, last_beat_at = excluded.last_beat_at, alerted_at = null`,
      [args.ws, args.kind, args.periodMs, args.nowMs],
    );
  });
}

interface BeatRow {
  kind: string;
  period_ms: string | number;
  beat_ms: string | number;
  alerted: boolean;
}

async function rows(db: Db, ws: string): Promise<BeatRow[]> {
  const r = await db.query<BeatRow>(
    `select kind, period_ms, (extract(epoch from last_beat_at) * 1000)::bigint as beat_ms, alerted_at is not null as alerted
       from scheduled_heartbeats where workspace_id = $1 order by kind`,
    [ws],
  );
  return r.rows;
}

export async function healthLine(db: Db, ws: string, nowMs: number): Promise<HealthItem[]> {
  return (await rows(db, ws)).map((r) => {
    const periodMs = Number(r.period_ms);
    const lastBeatMs = Number(r.beat_ms);
    const state = healthState(nowMs - lastBeatMs, periodMs);
    return {
      kind: r.kind,
      state,
      periodMs,
      lastBeatMs,
      label: `${kindName(r.kind)}: ${STATE_WORD[state]}. Last ran ${ago(nowMs - lastBeatMs)}.`,
    };
  });
}

/** Write one masked alert row per job that has newly stopped; returns how many were written. */
export async function runWatchdog(db: Db, ws: string, opts: { nowMs: number }): Promise<{ alerts: number }> {
  const stopped = (await healthLine(db, ws, opts.nowMs)).filter((h) => h.state === "stopped");
  const fresh = (await rows(db, ws)).filter((r) => !r.alerted).map((r) => r.kind);
  const toAlert = stopped.filter((h) => fresh.includes(h.kind));
  if (toAlert.length === 0) return { alerts: 0 };
  await db.writeInfra(`watchdog:${ws}:${crypto.randomUUID()}`, async (tx) => {
    for (const h of toAlert) {
      await tx.query(
        "update scheduled_heartbeats set alerted_at = to_timestamp($3 / 1000.0) where workspace_id = $1 and kind = $2",
        [ws, h.kind, opts.nowMs],
      );
      const entry = maskLogEntry({ code: "job_stopped", context: { kind: h.kind, periodMs: h.periodMs, silentForMs: opts.nowMs - h.lastBeatMs } });
      await recordDiagnostic(tx, { code: entry.code, context: entry.context });
    }
  });
  return { alerts: toAlert.length };
}
