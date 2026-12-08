"use client";
/**
 * Settings → North star (BP-19, F-S7-09; NORTH.settings): the target (qualified meetings, or
 * commitments at pre-seed) and the number of accounts to reach it. Empty means "not set".
 */
import { useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { Button } from "@/components/ds/Button";

let seq = 0;
const idem = () => `north.settings-${++seq}-${crypto.randomUUID()}`;
const num = (v: string): number | null => (v.trim() === "" ? null : Number(v));

export function NorthStarSettings({ db, ctx }: { db: Db; ctx: ActionContext }) {
  const [target, setTarget] = useState("");
  const [accounts, setAccounts] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    void (async () => {
      const { northStarSettings } = await import("@/lib/learning/north-star");
      const s = await northStarSettings(db, ctx.ws);
      setTarget(s.target != null ? String(s.target) : "");
      setAccounts(s.accountCount != null ? String(s.accountCount) : "");
      if (new URLSearchParams(window.location.search).get("section") === "north_star") {
        document.getElementById("north_star")?.scrollIntoView();
      }
    })().catch(() => undefined);
  }, [db, ctx.ws]);

  const onSave = async () => {
    const { saveNorthStarSettings } = await import("@/lib/learning/north-star");
    const r = await saveNorthStarSettings(db, ctx, { target: num(target), accountCount: num(accounts), idempotencyId: idem() });
    setStatus(r.ok ? "Saved." : r.message);
  };

  return (
    <section id="north_star" aria-labelledby="north-star-h">
      <h2 id="north-star-h">North star</h2>
      <p className="wrap">Your goal for qualified meetings, and how many accounts you plan to contact to reach it.</p>
      <label htmlFor="north-target">Target (qualified meetings)</label>
      <input id="north-target" type="number" inputMode="numeric" min={1} value={target} onChange={(e) => setTarget(e.target.value)} />
      <label htmlFor="north-accounts">Accounts to contact</label>
      <input id="north-accounts" type="number" inputMode="numeric" min={1} step={1} value={accounts} onChange={(e) => setAccounts(e.target.value)} />
      <p>
        <Button contract="NORTH.settings" onClick={() => void onSave()}>
          Save north star
        </Button>
      </p>
      <p className="status-line" role="status" aria-live="polite">
        {status}
      </p>
    </section>
  );
}
