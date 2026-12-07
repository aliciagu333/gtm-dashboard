"use client";

/**
 * "Sample data" banner (BP-24, F-S1-03, D571, Tier 1 controls SAMPLE.back, SAMPLE.clear). Shown on
 * every screen while the sample is open. "Back to my workspace" (signed-in founder) returns to the
 * real workspace; "Clear sample data" asks once, deletes the sample database and returns to the
 * real workspace (one audit row there) or, for a visitor, to sign-in (no audit row).
 */
import { useState } from "react";
import type { SampleEntry } from "@/lib/sample/browser";

export function SampleBanner({ entry, email, e2e }: { entry: SampleEntry; email: string | null; e2e: boolean }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const back = async () => {
    const b = await import("@/lib/sample/browser");
    b.leaveSampleSession();
    await b.closeActiveSampleDb();
    b.reloadForSample();
  };

  const clear = async () => {
    setBusy(true);
    setError(null);
    try {
      const [b, { createModeSwitch }, { clearSampleData }, { nowMs }] = await Promise.all([
        import("@/lib/sample/browser"),
        import("@/lib/auth/mode"),
        import("@/lib/sample/workspace"),
        import("@/lib/clock"),
      ]);
      const founder = entry === "founder";
      const modes = createModeSwitch({
        mode: founder ? "connected" : "signed_out",
        session: founder ? { email: email ?? "", signedInAtMs: nowMs() } : null,
      });
      modes.enterSample();
      let realDb = null;
      if (founder) realDb = await (await import("@/lib/app/browser-db")).initBrowserDb({ e2e });
      await clearSampleData({
        modes,
        realDb,
        idempotencyId: `sample.clear:${nowMs()}`,
        dropSampleDb: async () => {
          await b.closeActiveSampleDb();
          await b.deleteSampleIdb(e2e);
        },
      });
      await realDb?.close();
      b.leaveSampleSession();
      b.reloadForSample();
    } catch {
      setError("The sample couldn't be cleared. Reload the page and try again.");
      setBusy(false);
    }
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
      {error ? (
        <p role="alert" className="notice wrap">
          {error}
        </p>
      ) : null}
    </section>
  );
}
