"use client";

import type { ChipStatus } from "@/lib/backup/chip";

/**
 * Header backup-status chip (ARCHITECTURE_V2_INTEGRITY §3, §7). Announces the current state
 * politely (aria-live, not role=status: each screen keeps ONE status line, UI-44, D351)
 * and, when the current data is not backed up, offers one fix button (CHIP.fix).
 */
export function StatusChip({ status, onFix }: { status: ChipStatus | null; onFix?: () => void }) {
  if (!status) return null;
  return (
    <span className="chip" data-testid="backup-chip" data-contract="CHIP.status" aria-live="polite">
      <span>{status.text}</span>
      {status.needsFix && onFix ? (
        <button type="button" className="btn" data-contract="CHIP.fix" onClick={onFix}>
          Fix
        </button>
      ) : null}
    </span>
  );
}
