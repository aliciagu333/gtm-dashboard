/**
 * BP-09 (UI-15, UI-16, CC-31): the Approve button's state. Nothing reads "Approved" before the
 * worker's typed ok result; a refusal or a thrown error (network) leaves the card pending with
 * the reason; presses while one approve is in flight are ignored.
 */
import { APPROVAL_MESSAGES } from "./feedback";

export type ApproveOutcome = { ok: true; data?: { toast?: string } | null } | { ok: false; code: string; message: string };

export interface ApproveCardState {
  status: "pending" | "approving" | "approved";
  message: string | null;
}

export interface ApproveCard {
  readonly state: ApproveCardState;
  press(): Promise<void>;
}

export function createApproveCard(o: { approve: () => Promise<ApproveOutcome>; onChange?: (s: ApproveCardState) => void }): ApproveCard {
  let state: ApproveCardState = { status: "pending", message: null };
  let inFlight: Promise<void> | null = null;
  const set = (s: ApproveCardState) => {
    state = s;
    o.onChange?.(s);
  };
  return {
    get state() {
      return state;
    },
    press() {
      if (inFlight || state.status === "approved") return inFlight ?? Promise.resolve();
      set({ status: "approving", message: null });
      inFlight = (async () => {
        try {
          const r = await o.approve();
          if (r.ok === true) set({ status: "approved", message: r.data?.toast ?? "Approved." });
          else set({ status: "pending", message: r.message });
        } catch {
          set({ status: "pending", message: APPROVAL_MESSAGES.failed });
        } finally {
          inFlight = null;
        }
      })();
      return inFlight;
    },
  };
}
