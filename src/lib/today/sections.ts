/**
 * Today's sections in SCREENS_SPEC §1 order. An empty section is hidden, except Needs you, which
 * says "All clear". Agent asks show at most 5 a day; one Needs-you cell is marked "Do first".
 */
export type SectionId = "header" | "blockers" | "since" | "needs" | "asks" | "deck" | "deals" | "lastweek" | "status";

export interface NeedsCounts {
  replies: number;
  linkedin: number;
  next24h: number;
  approve: number;
}

export interface TodayInput {
  blockers: unknown[];
  hoursAway: number;
  needs: NeedsCounts;
  asks: unknown[];
  deck: number;
  deals: number;
  lastWeek: boolean;
}

export interface NeedsCell {
  id: keyof NeedsCounts;
  count: number;
  doFirst: boolean;
}

export interface TodaySection {
  id: SectionId;
  count?: number;
  text?: string;
  cells?: NeedsCell[];
}

export const MAX_ASKS_PER_DAY = 5;
/** "Since you left" shows after this many hours away. */
export const SINCE_HOURS = 4;
const CELL_ORDER: Array<keyof NeedsCounts> = ["replies", "linkedin", "next24h", "approve"];

export function todaySections(t: TodayInput): TodaySection[] {
  const out: TodaySection[] = [{ id: "header" }];
  if (t.blockers.length) out.push({ id: "blockers", count: t.blockers.length });
  if (t.hoursAway >= SINCE_HOURS) out.push({ id: "since" });
  const total = CELL_ORDER.reduce((s, k) => s + t.needs[k], 0);
  if (total === 0) out.push({ id: "needs", text: "All clear" });
  else {
    const first = CELL_ORDER.find((k) => t.needs[k] > 0);
    out.push({ id: "needs", count: total, cells: CELL_ORDER.map((k) => ({ id: k, count: t.needs[k], doFirst: k === first })) });
  }
  if (t.asks.length) out.push({ id: "asks", count: Math.min(MAX_ASKS_PER_DAY, t.asks.length) });
  if (t.deck > 0) out.push({ id: "deck", count: t.deck });
  if (t.deals > 0) out.push({ id: "deals", count: t.deals });
  if (t.lastWeek) out.push({ id: "lastweek" });
  out.push({ id: "status" });
  return out;
}
