/**
 * BP-08 queue sizing (F-S3-10, F-S1-10): one mixed list sorted by recommendation, holding no
 * more than the founder's daily minutes fit and no more drafts than today's send cap allows.
 */
export type ItemKind = "draft" | "reply" | "brief" | "linkedin";

/** Review time per item (D79): draft 20 s, reply 60 s, brief 120 s; a LinkedIn item is a draft. */
export const ITEM_SECONDS: Record<ItemKind, number> = { draft: 20, reply: 60, brief: 120, linkedin: 20 };

export interface QueueItem {
  id: string;
  kind: ItemKind;
  recommendation: number;
  version: number;
  /** Emails this item sends once approved (drafts count against the daily cap). */
  sends?: number;
}

export interface QueueLimits {
  minutesPerDay: number;
  sendCapLeft: number;
}

export interface BuiltQueue<T extends QueueItem> {
  items: T[];
  heldBack: number;
  /** How many more drafts generation may make today: only what still fits both limits. */
  generateMore: number;
}

export function buildQueue<T extends QueueItem>(all: T[], limits: QueueLimits): BuiltQueue<T> {
  const budget = Math.max(0, Math.floor(limits.minutesPerDay * 60));
  const capLeft = Math.max(0, Math.floor(limits.sendCapLeft));
  const sorted = [...all].sort((a, b) => b.recommendation - a.recommendation || a.id.localeCompare(b.id));
  const items: T[] = [];
  let seconds = 0;
  let sends = 0;
  for (const it of sorted) {
    const s = ITEM_SECONDS[it.kind];
    const n = it.sends ?? (it.kind === "draft" ? 1 : 0);
    if (seconds + s > budget) continue;
    if (n > 0 && sends + n > capLeft) continue;
    seconds += s;
    sends += n;
    items.push(it);
  }
  const draftsBySeconds = Math.floor((budget - seconds) / ITEM_SECONDS.draft);
  const generateMore = Math.max(0, Math.min(draftsBySeconds, capLeft - sends));
  return { items, heldBack: all.length - items.length, generateMore };
}
