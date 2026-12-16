"use client";

/**
 * Settings: the sample company (BP-24, SAMPLE.open, D571) and the tip of the day switch
 * (F-S1-14). In the sample, Settings shows only this: sending, keys and backups belong to the
 * real workspace.
 */
import { useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import { nowMs } from "@/lib/clock";

export function SampleSettings({ db, ws, sample, signedIn }: { db: Db | null; ws: string | null; sample: boolean; signedIn: boolean }) {
  const [tipsOn, setTipsOn] = useState<boolean | null>(null);
  const [status, setStatus] = useState("");
  useEffect(() => {
    if (!db) return;
    void (async () => setTipsOn(await (await import("@/lib/tips/today")).tipsEnabled(db)))();
  }, [db]);

  const open = async () => {
    const b = await import("@/lib/sample/browser");
    // Only a signed-in founder comes back to a workspace (and gets the audit row on clear).
    b.enterSampleSession(signedIn ? "founder" : "visitor");
    b.reloadForSample();
  };

  const toggleTips = async () => {
    if (!db || !ws || tipsOn === null) return;
    const r = await (await import("@/lib/tips/today")).setTipsEnabled(db, { role: "owner", ws, actorId: null }, { enabled: !tipsOn, idempotencyId: `tips:${nowMs()}` });
    if (r.ok) {
      setTipsOn(!tipsOn);
      setStatus(!tipsOn ? "Tips are on." : "Tips are off.");
    } else setStatus(r.message);
  };

  return (
    <section className="card" aria-labelledby="sample-settings-h">
      <h2 id="sample-settings-h">Sample company and tips</h2>
      {sample ? (
        <p className="wrap">
          You&rsquo;re in the sample company. Sending, your Claude key and backups belong to your real workspace; go back to it
          with &ldquo;Back to my workspace&rdquo; above.
        </p>
      ) : (
        <>
          <p className="wrap">
            Look around with an example company first. It lives apart from your data, can never send, and you can clear it any
            time.
          </p>
          <div className="action-row">
            <button type="button" className="btn" data-contract="SAMPLE.open" onClick={() => void open()}>
              Try the sample company
            </button>
          </div>
        </>
      )}
      <div className="action-row">
        <span className="wrap">Tip of the day: {tipsOn === null ? "…" : tipsOn ? "on" : "off"}</span>
        <button type="button" className="btn" data-contract="SETTINGS.tips" onClick={() => void toggleTips()} disabled={tipsOn === null}>
          {tipsOn ? "Turn off tips" : "Turn on tips"}
        </button>
      </div>
      {status ? (
        <p role="status" className="note">
          {status}
        </p>
      ) : null}
    </section>
  );
}
