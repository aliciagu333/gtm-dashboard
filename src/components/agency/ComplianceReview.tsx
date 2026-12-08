"use client";

/**
 * "Claims OK" / "Needs a change" on a draft for a flagged compliance reviewer (BP-33, F-S8-06,
 * contract COMPLY.review). The reviewer never sees Approve; Claims OK on the draft's current text
 * moves it to the Owner, and any edit voids it (the merge enforces both, compliance.claims_ok).
 * BP-08's review queue mounts it in place of Approve and passes the signed-op call (D666).
 */
import { useState } from "react";

export type ClaimsVerdict = "claims_ok" | "needs_change";

export function ComplianceReview({ ownerName, onDecide }: { ownerName: string; onDecide: (v: ClaimsVerdict) => Promise<{ ok: boolean; message?: string }> }) {
  const [done, setDone] = useState<ClaimsVerdict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const decide = async (v: ClaimsVerdict) => {
    setError(null);
    const r = await onDecide(v);
    if (r.ok) setDone(v);
    else setError(r.message ?? "That didn't save. Try again.");
  };
  if (done) return <p className="wrap">{done === "claims_ok" ? `Claims OK. Moved to the Owner (${ownerName}) to approve.` : "Sent back for a change."}</p>;
  return (
    <div data-contract="COMPLY.review" className="action-row">
      <button type="button" className="btn" onClick={() => void decide("claims_ok")}>
        Claims OK
      </button>
      <button type="button" className="btn" onClick={() => void decide("needs_change")}>
        Needs a change
      </button>
      {error ? <p className="field-error wrap">{error}</p> : null}
    </div>
  );
}
