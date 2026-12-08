/**
 * Ramp inputs (DB-62, JOB-36): clean days and calendar-day differences in the mailbox's local
 * zone. A clean day is a local calendar day with at least one email sent and no bounce or
 * complaint; each day counts once. BP-12a's rampCap turns clean days into the daily cap.
 */
import { localParts } from "@/lib/schedule/window";

export interface DayStats {
  day: string;
  sent: number;
  bounces: number;
  complaints: number;
}

export function countCleanDays(history: readonly DayStats[]): number {
  const byDay = new Map<string, DayStats>();
  for (const h of history) {
    const prev = byDay.get(h.day);
    byDay.set(h.day, prev ? { day: h.day, sent: Math.max(prev.sent, h.sent), bounces: Math.max(prev.bounces, h.bounces), complaints: Math.max(prev.complaints, h.complaints) } : h);
  }
  let n = 0;
  for (const d of byDay.values()) if (d.sent > 0 && d.bounces === 0 && d.complaints === 0) n += 1;
  return n;
}

/** Whole local calendar days from a to b (DST days count as one day, JOB-36). */
export function localDayDiff(aMs: number, bMs: number, zone: string): number {
  const a = localParts(aMs, zone);
  const b = localParts(bMs, zone);
  return Math.round((Date.UTC(b.y, b.mo - 1, b.d) - Date.UTC(a.y, a.mo - 1, a.d)) / 86_400_000);
}
