"use client";

/**
 * The estimate shown before every bulk action (BP-03d, GC-G3; contracts BULK.estimate.confirm
 * and BULK.estimate.cancel). It says how many accounts will run, what it may cost at most, and
 * why a first run is limited to 10 accounts. Start reserves the cost and starts the run; Cancel
 * closes the estimate and spends nothing. Used by the test-only route until BP-05b adds the
 * real "Research these accounts" button.
 */
import { Button } from "./Button";

export interface BulkEstimateView {
  requested: number;
  accepted: number;
  usd: number;
  cappedReason: string | null;
}

const usd = (n: number) => `$${(Math.ceil(n * 100) / 100).toFixed(2)}`;

export function BulkEstimate({
  estimate,
  onStart,
  onCancel,
}: {
  estimate: BulkEstimateView;
  onStart: () => void;
  onCancel: () => void;
}) {
  const of = estimate.accepted < estimate.requested ? `${estimate.accepted} of ${estimate.requested}` : `${estimate.accepted}`;
  return (
    <section className="card" aria-labelledby="bulk-est-h">
      <h2 id="bulk-est-h">Before you start</h2>
      <p className="wrap">
        Research {of} accounts. Estimated cost: up to {usd(estimate.usd)} (our estimate). It counts against your daily
        limit.
      </p>
      {estimate.cappedReason ? <p className="wrap">{estimate.cappedReason}</p> : null}
      <div className="stack">
        <Button contract="BULK.estimate.confirm" primary onClick={onStart}>
          Start
        </Button>
        <Button contract="BULK.estimate.cancel" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
