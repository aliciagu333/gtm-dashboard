"use client";

/**
 * Approve all (BP-09, F-S3-17). Shown only with 2+ eligible accounts. The summary always comes
 * first, in a dialog whose heading takes focus; "Approve N" approves each account on its own
 * (a changed one is excluded and named); Cancel or Esc approves nothing and returns focus.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { BulkSummary } from "@/lib/approval/bulk";
import { Button } from "@/components/ds/Button";

export function BulkApprove({
  db,
  ws,
  ctx,
  nowMs,
  session,
  onStatus,
}: {
  db: Db;
  ws: string;
  ctx: ActionContext;
  nowMs: () => number;
  session: { signedIn: boolean; email: string } | null;
  /** The host screen's status line; without it the outcome shows in this control's own status. */
  onStatus?: (message: string) => void;
}) {
  const [available, setAvailable] = useState(false);
  const [summary, setSummary] = useState<BulkSummary | null>(null);
  const [ownStatus, setOwnStatus] = useState<string | null>(null);
  const setStatus = (m: string | null) => (onStatus ? onStatus(m ?? "") : setOwnStatus(m));
  const status = onStatus ? null : ownStatus;
  const [busy, setBusy] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const approvalCtx = { ...ctx, actorKind: "user" as const, gesture: "click" as const, session };

  const refresh = useCallback(async () => {
    const { bulkAvailable } = await import("@/lib/approval/bulk");
    setAvailable(await bulkAvailable(db, ws, { nowMs: nowMs() }));
  }, [db, ws, nowMs]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (summary && !d.open) {
      d.showModal();
      headingRef.current?.focus();
    }
    if (!summary && d.open) d.close();
  }, [summary]);

  const backToOpener = () => requestAnimationFrame(() => openerRef.current?.focus());

  const onOpen = async () => {
    setStatus(null);
    const { openBulkSummary } = await import("@/lib/approval/bulk");
    const r = await openBulkSummary(db, approvalCtx, { nowMs: nowMs() });
    if (!r.ok) setStatus(r.message);
    else setSummary(r.data);
  };

  const onCancel = async () => {
    if (summary) {
      const { cancelBulk } = await import("@/lib/approval/bulk");
      await cancelBulk(db, approvalCtx, { batchId: summary.batchId });
    }
    setSummary(null);
    backToOpener();
  };

  const onConfirm = async () => {
    if (!summary || busy) return;
    setBusy(true);
    try {
      const { confirmBulk } = await import("@/lib/approval/bulk");
      const r = await confirmBulk(db, approvalCtx, { batchId: summary.batchId, nowMs: nowMs() });
      if (!r.ok) setStatus(r.message);
      else {
        const named = r.data!.excluded.map((e) => `${e.company} (${e.label})`);
        setStatus(named.length ? `${r.data!.message}. Not approved: ${named.join(", ")}.` : r.data!.message);
      }
    } finally {
      setBusy(false);
      setSummary(null);
      // Focus returns to Approve all (UI-01). Its visibility is re-checked on the next load, not
      // now, so the button the founder just used does not vanish under the focus.
      backToOpener();
    }
  };

  return (
    <>
      {available ? (
        <Button contract="BULK.open" trustedOnly buttonRef={openerRef} onClick={() => void onOpen()} pendingUntilHydrated>
          Approve all
        </Button>
      ) : null}
      {status ? (
        <p role="status" className="wrap">
          {status}
        </p>
      ) : null}
      <dialog
        ref={dialogRef}
        className="card report-dialog"
        aria-labelledby="bulk-h"
        onCancel={(e) => {
          e.preventDefault();
          void onCancel();
        }}
      >
        {summary ? (
          <div className="stack">
            <h2 id="bulk-h" tabIndex={-1} ref={headingRef}>
              Approve {summary.eligible.length} accounts?
            </h2>
            <p className="wrap">
              {summary.totals.companies} companies, {summary.totals.people} people, {summary.totals.emails} emails and {summary.totals.linkedin} LinkedIn steps you send yourself.
              First start {summary.firstStart}, last start {summary.lastStart}; no day goes over {summary.cap} emails.
            </p>
            <ul className="stack">
              {summary.eligible.map((e) => (
                <li key={e.accountId} className="wrap">
                  {e.name} ({e.company}): {e.people.map((p) => p.name).join(", ")} · {e.emails} emails, {e.linkedin} to send yourself · starts {e.start}
                </li>
              ))}
            </ul>
            {summary.heldBack.length ? (
              <>
                <h3>Held back for your own review</h3>
                <ul className="stack">
                  {summary.heldBack.map((h) => (
                    <li key={h.accountId} className="wrap">
                      {h.name} ({h.company}): {h.label}
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
            <div className="deck-card-actions">
              <Button contract="BULK.confirm" primary trustedOnly disabled={busy || summary.eligible.length === 0} onClick={() => void onConfirm()}>
                {`Approve ${summary.eligible.length}`}
              </Button>
              <Button contract="BULK.cancel" onClick={() => void onCancel()}>
                Cancel
              </Button>
            </div>
          </div>
        ) : null}
      </dialog>
    </>
  );
}
