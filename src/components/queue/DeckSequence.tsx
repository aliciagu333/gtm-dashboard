"use client";

/**
 * The card's sequence (BP-08, DECK.sequence / DECK.edit / DECK.regenerate): full bodies with the
 * To line, edited in place with autosave, and Regenerate. An edit saves a new body version and
 * sends the step back for checks, so no approval holds for the old text (BP-07's saveDraftEdit).
 * Regenerate writes new versions and the card returns to "Needs review"; over the cost cap it is
 * refused with the reason.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { DraftView } from "@/lib/drafts/actions";
import { Button } from "@/components/ds/Button";
import { nowMs } from "@/lib/clock";

export function DeckSequence({ db, ctx, accountId, editing }: { db: Db; ctx: ActionContext; accountId: string; editing: boolean }) {
  const [drafts, setDrafts] = useState<DraftView[] | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Text typed but not saved yet, by step, with the timer that will save it. */
  const pending = useRef(new Map<string, { body: string; timer: ReturnType<typeof setTimeout> }>());

  const load = useCallback(async () => {
    const { listAccountDrafts } = await import("@/lib/drafts/actions");
    const r = await listAccountDrafts(db, ctx.ws, accountId);
    setDrafts(r?.drafts ?? []);
  }, [db, ctx.ws, accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  const saveNow = useCallback(async () => {
    const edits = [...pending.current];
    pending.current.clear();
    for (const [stepId, { body, timer }] of edits) {
      clearTimeout(timer);
      const { editStep } = await import("@/lib/queue/edit");
      const r = await editStep(db, ctx, { stepId, body });
      // Leaving the editor shows this text again, so it has to be the saved one.
      if (r.ok) setDrafts((ds) => ds?.map((d) => (d.stepId === stepId ? { ...d, body } : d)) ?? ds);
      setStatus(r.ok ? "Saved" : r.message);
    }
  }, [db, ctx]);

  // The card closing, or the page being left, saves what was typed; it used to drop it (D272).
  const latest = useRef(saveNow);
  useEffect(() => {
    latest.current = saveNow;
  }, [saveNow]);
  useEffect(() => {
    const onHide = () => void latest.current();
    window.addEventListener("pagehide", onHide);
    return () => {
      window.removeEventListener("pagehide", onHide);
      onHide();
    };
  }, []);

  const onEdit = (stepId: string, body: string): void => {
    setStatus("Saving…");
    const prev = pending.current.get(stepId);
    if (prev) clearTimeout(prev.timer);
    pending.current.set(stepId, { body, timer: setTimeout(() => void saveNow(), 400) });
  };

  const regenerate = async (): Promise<void> => {
    setBusy(true);
    setStatus("Writing new drafts…");
    try {
      await saveNow();
      const [{ regenerateStep }, { browserAgentCall }, { founderZone }] = await Promise.all([
        import("@/lib/queue/edit"),
        import("@/components/drafts/agent-call"),
        import("@/lib/app/cost-view"),
      ]);
      const e2e = !!(globalThis as unknown as { __GTM_E2E__?: unknown }).__GTM_E2E__;
      const call = await browserAgentCall(db, ctx.ws, {
        e2e,
        getKey: async () => {
          const { KeyStore, idbBackend } = await import("@/lib/ai/keystore");
          return new KeyStore({ backend: idbBackend() }).get();
        },
      });
      const r = await regenerateStep(db, ctx, { accountId, call: call as never, nowMs: nowMs(), zone: founderZone() });
      setStatus(r.ok ? "Needs review" : r.message);
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (drafts === null) return <p aria-busy="true">Loading the sequence…</p>;
  return (
    <div className="stack deck-sequence">
      {drafts.map((d) => (
        <div key={d.stepId} className="stack">
          <p className="muted">
            Step {d.stepNo} · day {d.dayOffset}
          </p>
          <p>To: {d.personName ?? "No contact yet"}</p>
          {d.subject ? <p>Subject: {d.subject}</p> : null}
          {editing ? (
            <label className="field">
              <span>Draft, step {d.stepNo}</span>
              <textarea defaultValue={d.body} rows={8} onChange={(e) => onEdit(d.stepId, e.target.value)} onBlur={() => void saveNow()} />
            </label>
          ) : (
            <p className="wrap pre-wrap">{d.body}</p>
          )}
        </div>
      ))}
      <Button contract="DECK.regenerate" pendingUntilHydrated disabled={busy} onClick={() => void regenerate()}>
        Regenerate
      </Button>
      {status ? <p role="status">{status}</p> : null}
    </div>
  );
}
