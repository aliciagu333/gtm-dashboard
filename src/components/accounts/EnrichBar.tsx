"use client";
/** ENRICH.run on the Accounts list (BP-30, D630): shown only with a connected vendor; estimate first, then Start. */
import { useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { hasVendorKey, runEnrichment, type EnrichDeps } from "@/lib/enrich/actions";
import { formatUsd } from "@/lib/cost/reservation";

export function EnrichBar({
  db,
  ctx,
  deps,
  accountIds,
  nowMs,
  onDone,
  onStatus,
}: {
  db: Db;
  ctx: ActionContext;
  deps: EnrichDeps;
  accountIds: string[];
  nowMs: () => number;
  onDone: () => void;
  onStatus: (s: string) => void;
}) {
  const [ready, setReady] = useState<{ id: string; name: string } | null>(null);
  const [estimate, setEstimate] = useState<{ accounts: number; usd: number } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void (async () => {
      for (const v of deps.vendors) if (await hasVendorKey(deps, v.id)) return setReady({ id: v.id, name: v.name });
      setReady(null);
    })();
  }, [deps]);
  if (!ready || accountIds.length === 0) return null;
  const run = async (estimateSeen: boolean) => {
    setBusy(true);
    try {
      const r = await runEnrichment(db, ctx, { accountIds, vendorId: ready.id, estimateSeen, nowMs: nowMs() }, deps);
      if (r.code === "needs_estimate" && r.estimate) return setEstimate(r.estimate);
      setEstimate(null);
      if (!r.ok) return onStatus(r.message ?? "Enrichment didn't run.");
      onStatus(`${r.enriched} ${r.enriched === 1 ? "account" : "accounts"} enriched from ${ready.name}. Shown as evidence with its source.`);
      onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="action-row">
      <button type="button" className="btn" data-contract="ENRICH.run" disabled={busy} onClick={() => void run(false)}>
        Enrich with {ready.name}
      </button>
      {estimate ? (
        <div className="notice">
          <p className="wrap">
            Estimate: {estimate.accounts} {estimate.accounts === 1 ? "account" : "accounts"}, up to {formatUsd(estimate.usd)} on your {ready.name} plan. It runs once per account.
          </p>
          <button type="button" className="btn" disabled={busy} onClick={() => void run(true)}>
            Start
          </button>{" "}
          <button type="button" className="btn" onClick={() => setEstimate(null)}>
            Cancel
          </button>
        </div>
      ) : null}
    </div>
  );
}
