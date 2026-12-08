/**
 * The "Your data" page's plain list (BP-23, SEC-49): where data lives and what each place holds or
 * processes, from the one data-location registry (D641), plus what deleting keeps (D561).
 */
import { STORES } from "../data-location/stores";

export interface DataPlace {
  place: string;
  holds: string;
}

export const WHERE_DATA_LIVES: readonly DataPlace[] = [
  ...STORES.filter((s) => s.kind === "writes").map((s) => ({ place: s.label, holds: s.holds })),
  {
    place: "Kept after you delete",
    holds:
      "Only the do-not-email list: a scrambled code for each person who opted out, with the reason and date, so they are never emailed again. Nothing else.",
  },
];
