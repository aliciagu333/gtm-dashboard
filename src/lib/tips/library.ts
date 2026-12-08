/**
 * Tip of the day library (BP-24, F-S1-14, D573): the vetted rows of docs/content/TIPS.md,
 * generated into library.data.json (`pnpm tips:gen`). A tip whose source stopped resolving
 * (`pnpm tips:check`) is `hidden` and never shows.
 */
import TIP_ROWS from "./library.data.json";

export type NeedsYouType = "replies" | "linkedin" | "next24h" | "approve";

export interface Tip {
  id: string;
  type: NeedsYouType;
  text: string;
  sourceLabel: string;
  url: string;
  date: string;
  tier: "T1" | "T2" | "T3";
  hidden: boolean;
}

/** The Needs-you cells in urgency order (SCREENS_SPEC §1). */
export const NEEDS_YOU_ORDER: readonly NeedsYouType[] = ["replies", "linkedin", "next24h", "approve"];

export const TIPS: readonly Tip[] = TIP_ROWS as Tip[];
