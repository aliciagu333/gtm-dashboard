"use client";

/**
 * "Pause sending?" confirmation (F-S4-10, UI-46): a plain accessible modal dialog (no menu
 * library), with the effect stated in words. Contracts: SEND.pause.workspace, SEND.pause.mailbox.
 */
import { useId } from "react";
import { Button } from "@/components/ds/Button";

export interface PauseConfirmProps {
  open: boolean;
  scope: "workspace" | "mailbox";
  mailbox?: string;
  /** Shown on a device without the sending lock: the sending device applies it within a minute. */
  holderName?: string | null;
  busy?: boolean;
  /** The confirm button's control id (defaults by scope). */
  contract?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function PauseConfirm({ open, scope, mailbox, holderName, busy, contract, onConfirm, onCancel }: PauseConfirmProps) {
  const id = useId();
  if (!open) return null;
  const titleId = `${id}-title`;
  const bodyId = `${id}-body`;
  const what = scope === "workspace" ? "every email from this workspace" : `emails from ${mailbox ?? "this mailbox"}`;
  return (
    <div className="dialog-backdrop">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={bodyId} className="dialog card">
        <h2 id={titleId} className="dialog-title">
          Pause sending?
        </h2>
        <p id={bodyId} className="wrap">
          This stops {what} within a minute. Nothing scheduled is lost; you can resume at any time.
          {holderName ? ` ${holderName} sends for you, so it applies the pause within a minute.` : ""}
        </p>
        <div className="action-row">
          <Button contract={contract ?? (scope === "workspace" ? "SEND.pause.workspace" : "SEND.pause.mailbox")} primary onClick={onConfirm} disabled={busy}>
            Pause sending
          </Button>
          <Button contract="CMP.dialog.cancel" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </div>
    </div>
  );
}
