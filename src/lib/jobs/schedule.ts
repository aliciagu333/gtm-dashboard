/**
 * Working-window scheduling and time-zone handling (bugs JOB-44/JOB-45, DB-60). All wall-clock
 * maths is done through Intl.DateTimeFormat on an epoch number — never `new Date` (CC-25) — so
 * a laptop time-zone change is detected and every scheduled job is recomputed into the new
 * zone's working window [08:00, 18:00). Date.UTC (a pure function, not `new Date`) converts a
 * wall time back to an epoch instant.
 */
import type { Db } from "../db/open";
const WORK_START_HOUR = 8;
const WORK_END_HOUR = 18;
const DAY_MS = 86_400_000;

interface WallParts {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

export function partsInZone(ms: number, zone: string): WallParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(ms)) p[part.type] = part.value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

/** The local clock hour (0–23) of an instant in a zone. */
export function localHourInZone(ms: number, zone: string): number {
  return partsInZone(ms, zone).h;
}

/** The zone's UTC offset (ms) at an instant: wall-time-as-UTC minus the real instant. */
function zoneOffsetMs(ms: number, zone: string): number {
  const p = partsInZone(ms, zone);
  return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - ms;
}

/** The epoch instant for a wall time in a zone (one offset correction handles DST). */
export function wallToEpoch(y: number, mo: number, d: number, h: number, mi: number, zone: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, 0);
  const offset = zoneOffsetMs(guess, zone);
  return guess - offset;
}

/** The next 08:00 local instant strictly after nowMs, in the working window [08:00, 18:00). */
export function nextWorkingWindow(nowMs: number, zone: string): number {
  const today = partsInZone(nowMs, zone);
  let candidate = wallToEpoch(today.y, today.mo, today.d, WORK_START_HOUR, 0, zone);
  if (candidate <= nowMs) {
    const next = partsInZone(nowMs + DAY_MS, zone);
    candidate = wallToEpoch(next.y, next.mo, next.d, WORK_START_HOUR, 0, zone);
  }
  return candidate;
}

/** True when a job's current run time already falls inside the working window. */
export function isInWorkingWindow(ms: number, zone: string): boolean {
  const h = localHourInZone(ms, zone);
  return h >= WORK_START_HOUR && h < WORK_END_HOUR;
}

/** A laptop time-zone change is any change of IANA zone id. */
export function detectTimeZoneChange(fromZone: string, toZone: string): boolean {
  return fromZone !== toZone;
}

export interface ScheduledJob {
  id: string;
  runAfterMs: number;
}

/** Pure recompute: move each job to the new zone's next working window. */
export function recomputeSchedules(
  jobs: ScheduledJob[],
  opts: { fromZone: string; toZone: string; nowMs: number },
): ScheduledJob[] {
  if (!detectTimeZoneChange(opts.fromZone, opts.toZone)) return jobs;
  return jobs.map((j) => ({ id: j.id, runAfterMs: nextWorkingWindow(j.runAfterMs, opts.toZone) }));
}

/**
 * Recompute every scheduled (queued/retrying) job's run time into the new zone's working
 * window when the laptop time zone changes (JOB-45). Returns how many jobs were moved.
 */
export async function recomputeSchedulesInDb(
  db: Db,
  opts: { fromZone: string; toZone: string; nowMs: number },
): Promise<number> {
  if (!detectTimeZoneChange(opts.fromZone, opts.toZone)) return 0;
  const rows = await db.query<{ id: string; ms: string }>(
    "select id, (extract(epoch from run_after)*1000)::bigint as ms from jobs where status in ('queued','retrying')",
  );
  let count = 0;
  for (const row of rows.rows) {
    const next = nextWorkingWindow(Number(row.ms), opts.toZone);
    // Routed through writeInfra (BR-3): exactly-once, no founder change-counter bump.
    await db.writeInfra(`reschedule:${row.id}:${crypto.randomUUID()}`, async (tx) => {
      await tx.query("update jobs set run_after = to_timestamp($2 / 1000.0) where id = $1", [row.id, next]);
    });
    count++;
  }
  return count;
}
