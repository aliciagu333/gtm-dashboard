/**
 * Choosing today's tip (BP-24, F-S1-14, D573). The tip's type is the first Needs-you cell with
 * something in it, in urgency order. Within a type the tips rotate by calendar day, so a tip comes
 * back only after every other tip of its type has shown (each type has at least 30, so never
 * within 30 days); tips already shown in the last 30 days are skipped as well, and hidden tips
 * never show.
 */
import { NEEDS_YOU_ORDER, TIPS, type NeedsYouType, type Tip } from "./library";

const DAY_MS = 86_400_000;
export const NO_REPEAT_DAYS = 30;

export type NeedsYouCounts = Partial<Record<NeedsYouType, number>>;

export function topNeedsYouType(counts: NeedsYouCounts): NeedsYouType | null {
  for (const t of NEEDS_YOU_ORDER) if ((counts[t] ?? 0) > 0) return t;
  return null;
}

export function pickTip(opts: {
  type: NeedsYouType;
  nowMs: number;
  shown?: readonly { id: string; atMs: number }[];
  tips?: readonly Tip[];
}): Tip | null {
  const pool = (opts.tips ?? TIPS).filter((t) => t.type === opts.type && !t.hidden);
  if (pool.length === 0) return null;
  const recent = new Set((opts.shown ?? []).filter((s) => s.atMs > opts.nowMs - NO_REPEAT_DAYS * DAY_MS).map((s) => s.id));
  const day = Math.floor(opts.nowMs / DAY_MS);
  for (let i = 0; i < pool.length; i++) {
    const t = pool[(day + i) % pool.length];
    if (!recent.has(t.id)) return t;
  }
  return null;
}
