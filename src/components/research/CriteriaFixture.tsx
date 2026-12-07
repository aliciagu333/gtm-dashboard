"use client";

/**
 * The gallery's CRIT.override fixture (BP-05a, until BP-06's account page): a researched
 * account's criteria from the browser database. Shown only when Playwright asked for one
 * (window.__GTM_E2E__ seedAccount); it marks <body data-storage> like the app once loaded.
 */
import { useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { CriteriaView } from "@/lib/app/research-e2e";
import type { E2EConfig } from "@/lib/app/fakes-bridge";
import { CriteriaPanel } from "./CriteriaPanel";
import { StatusLine } from "../ds/StatusLine";

export function CriteriaFixture({ cfg }: { cfg: E2EConfig }) {
  const [view, setView] = useState<CriteriaView | null>(null);
  const [status, setStatus] = useState("");
  const ref = useRef<{ db: Db; ws: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { openCriteriaFixture } = await import("@/lib/app/research-e2e");
        const out = await openCriteriaFixture(cfg);
        if (cancelled) return;
        ref.current = { db: out.db, ws: out.ws };
        setView(out.view);
        document.body.dataset.storage = "ready";
      } catch (e) {
        if (!cancelled) {
          document.body.dataset.storage = "failed";
          setStatus(`Couldn't open local storage: ${(e as Error)?.message ?? String(e)}`);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [cfg]);

  const onSave = async (position: number, state: CriteriaView["criteria"][number]["state"], note: string): Promise<string | null> => {
    const r0 = ref.current;
    if (!r0 || !view) return "Still loading. Try again.";
    const lib = await import("@/lib/app/research-e2e");
    const r = await lib.saveOverride(r0.db, r0.ws, { accountId: view.accountId, position, state, note });
    if (!r.ok) return r.message;
    setView(await lib.loadCriteriaView(r0.db, r0.ws));
    setStatus(`Criterion ${position} saved.`);
    return null;
  };

  return (
    <section aria-labelledby="g-criteria">
      <h2 id="g-criteria">Criteria</h2>
      {view ? (
        <CriteriaPanel title={view.accountName} fit={view.fit} items={view.criteria} by={cfg.name ?? "you"} onSave={onSave} />
      ) : (
        <p className="wrap muted">Loading the account…</p>
      )}
      <StatusLine message={status} />
    </section>
  );
}
