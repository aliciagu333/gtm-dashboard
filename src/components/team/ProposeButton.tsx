"use client";

/**
 * "Send to {Owner}" on a prepared draft (BP-32 step 4, F-S3-11, contract DRAFT.propose). A Member or
 * Admin proposes; the Owner sees "Prepared by {name}" with a diff and approves it on its own, never in
 * bulk. BP-08's review queue mounts it in place of Approve for anyone but the Owner.
 */
import { useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { proposeForApproval } from "@/lib/shared/proposals";

export function ProposeButton({ db, ctx, sequenceId, before, after, ownerName, nowMs }: { db: Db; ctx: ActionContext; sequenceId: string; before: string; after: string; ownerName: string; nowMs: () => number }) {
  const [state, setState] = useState<"idle" | "waiting">("idle");
  const [error, setError] = useState<string | null>(null);
  if (state === "waiting") return <p className="wrap">Waiting for {ownerName}</p>;
  return (
    <>
      <button
        type="button"
        className="btn"
        data-contract="DRAFT.propose"
        onClick={async () => {
          const r = await proposeForApproval(db, ctx, { sequenceId, before, after, nowMs: nowMs() });
          if (r.ok) setState("waiting");
          else setError(r.message);
        }}
      >
        Send to {ownerName}
      </button>
      {error ? <p className="field-error wrap">{error}</p> : null}
    </>
  );
}
