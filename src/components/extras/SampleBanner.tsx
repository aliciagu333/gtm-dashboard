"use client";

/**
 * "Sample data" banner (BP-24, F-S1-03, D571, Tier 1 controls SAMPLE.back, SAMPLE.clear). Shown on
 * every screen while the sample is open. "Back to my workspace" (signed-in founder) returns to the
 * real workspace; "Clear sample data" asks once, deletes the sample database and returns to the
 * real workspace (one audit row there) or, for a visitor, to sign-in (no audit row).
 */
import { useState } from "react";
import type { SampleEntry } from "@/lib/sample/browser";

export function SampleBanner({ entry }: { entry: SampleEntry }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const back = async () => {
    const b = await import("@/lib/sample/browser");
    b.leaveSampleSession();
    b.reloadForSample();
  };

  // Finished on the next load, before any database opens (src/lib/sample/browser.ts).
  const clear = async () => {
    setBusy(true);
    const b = await import("@/lib/sample/browser");
    b.requestSampleClear(entry);
    b.leaveSampleSession();
    b.reloadForSample();
  };

  return (
    <section className="banner sample-banner" aria-label="Sample data">
      <p className="banner-message wrap">
        <strong>Sample data.</strong> This is an example company. Nothing here is real, and nothing can be approved or sent.
      </p>
      <div className="action-row">
        {entry === "founder" ? (
          <button type="button" className="btn" data-contract="SAMPLE.back" onClick={() => void back()} disabled={busy}>
            Back to my workspace
          </button>
        ) : null}
        {confirming ? (
          <>
            <span className="wrap">Delete the sample? Your own data is not touched.</span>
            <button type="button" className="btn btn-primary" data-contract="SAMPLE.clear.confirm" onClick={() => void clear()} disabled={busy}>
              Clear sample data
            </button>
            <button type="button" className="btn" onClick={() => setConfirming(false)} disabled={busy}>
              Keep it
            </button>
          </>
        ) : (
          <button type="button" className="btn" data-contract="SAMPLE.clear" onClick={() => setConfirming(true)}>
            Clear sample data
          </button>
        )}
      </div>
    </section>
  );
}
