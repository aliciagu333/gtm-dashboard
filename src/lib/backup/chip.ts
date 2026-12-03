/**
 * Header backup status chip (ARCHITECTURE_V2_INTEGRITY §3). "Saved · Backed up 2 min ago ✓"
 * when the current data is backed up; "Not backed up" (with a fix) when there are founder
 * changes since the last verified backup, or none at all; "Backing up…" while a backup runs.
 */
export type ChipState = "backed_up" | "not_backed_up" | "saving";

export interface ChipInput {
  currentChangeCounter: number;
  lastVerifiedChangeCounter: number | null;
  lastVerifiedAtMs: number | null;
  saving: boolean;
}

export interface ChipStatus {
  state: ChipState;
  text: string;
  needsFix: boolean;
}

export function relativeAgo(atMs: number, nowMs: number): string {
  const d = Math.max(0, nowMs - atMs);
  if (d < 60_000) return "just now";
  const min = Math.floor(d / 60_000);
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(d / 3_600_000);
  if (h < 24) return `${h} h ago`;
  return `${Math.floor(d / 86_400_000)} d ago`;
}

export function chipStatus(i: ChipInput, nowMs: number): ChipStatus {
  if (i.saving) return { state: "saving", text: "Backing up…", needsFix: false };
  if (i.lastVerifiedChangeCounter === null || i.lastVerifiedAtMs === null) {
    return { state: "not_backed_up", text: "Not backed up", needsFix: true };
  }
  if (i.currentChangeCounter > i.lastVerifiedChangeCounter) {
    return { state: "not_backed_up", text: "Not backed up", needsFix: true };
  }
  return { state: "backed_up", text: `Saved · Backed up ${relativeAgo(i.lastVerifiedAtMs, nowMs)} ✓`, needsFix: false };
}
