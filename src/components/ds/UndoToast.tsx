/**
 * Undo toast (F-X-04, UI-44). After a reversible action it shows the outcome, an Undo action
 * and a close ×. It never auto-dismisses (no timer): it stays until dismissed or focus leaves,
 * so Undo is never missed. The outcome is also announced on the shared status line.
 */
import { Button } from "./Button";

export function UndoToast({
  message,
  undo,
  onUndo,
  onClose,
}: {
  message: string;
  undo: { contract: string; label: string };
  onUndo?: () => void;
  onClose?: () => void;
}) {
  return (
    <div className="toast" role="group" aria-label="Action result">
      <span className="toast-message wrap">{message}</span>
      <Button contract={undo.contract} onClick={onUndo}>
        {undo.label}
      </Button>
      <button
        type="button"
        className="toast-close"
        data-contract="CMP.toast.close"
        aria-label="Close"
        onClick={onClose}
      >
        ×
      </button>
    </div>
  );
}
