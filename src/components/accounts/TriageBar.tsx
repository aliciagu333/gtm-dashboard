"use client";

/**
 * Accounts: saved views (VIEW.save, Tier 2) and bulk triage (BULK.triage, Tier 1, D620).
 * Bulk offers only Later, Skip (with one of four reasons) and Research again (estimate first);
 * approving and sending are never offered and the action layer refuses them anyway. Rows the
 * state machine refuses are left untouched and listed with the reason.
 */
import { useCallback, useEffect, useId, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { ListState } from "@/lib/accounts/url-state";
import type { BulkResult } from "@/lib/bulk/triage";
import type { SkipReason } from "@/lib/accounts/triage";
import { formatUsdUpTo } from "@/lib/ui/format-number";
import { Button } from "@/components/ds/Button";

const FILTER_KEYS = ["owner", "tier", "strength", "last"] as const;

export function SavedViews({ db, ctx, state, onApply, onStatus }: { db: Db; ctx: ActionContext; state: ListState; onApply: (s: ListState) => void; onStatus: (m: string) => void }) {
  const [views, setViews] = useState<{ id: string; name: string }[]>([]);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const nameId = useId();

  const load = useCallback(async () => {
    const { listViews } = await import("@/lib/views/saved");
    setViews(await listViews(db, { ws: ctx.ws, kind: "research" }));
  }, [db, ctx.ws]);
  useEffect(() => void load(), [load]);

  const onSave = async () => {
    const { saveView } = await import("@/lib/views/saved");
    const filters: Record<string, unknown> = {};
    for (const k of FILTER_KEYS) if (state[k]) filters[k] = state[k];
    const r = await saveView(db, ctx, { name, kind: "research", filters, sort: { by: state.sort, dir: state.dir } });
    if (!r.ok) {
      setError(r.message);
      return;
    }
    setError(null);
    setNaming(false);
    setName("");
    onStatus(`Saved view “${name.trim()}”.`);
    await load();
  };

  const onOpen = async (id: string) => {
    const { openView } = await import("@/lib/views/saved");
    const v = await openView(db, { ws: ctx.ws, id });
    if (!v.found) {
      onStatus(v.notice ?? "");
      return;
    }
    const next = { ...state, owner: null, tier: null, strength: null, last: null } as Record<string, unknown>;
    for (const k of FILTER_KEYS) if (typeof v.filters[k] === "string") next[k] = v.filters[k];
    if (typeof v.sort.by === "string") next.sort = v.sort.by;
    if (v.sort.dir === "asc" || v.sort.dir === "desc") next.dir = v.sort.dir;
    onApply(next as ListState);
    onStatus(v.notice ?? `Showing “${v.name}”.`);
  };

  return (
    <div className="bulk-bar" aria-label="Saved views" role="group">
      {views.map((v) => (
        <button key={v.id} type="button" className="btn" data-contract="VIEW.open" onClick={() => void onOpen(v.id)}>
          {v.name}
        </button>
      ))}
      {naming ? (
        <>
          <label htmlFor={nameId}>View name</label>
          <input id={nameId} value={name} maxLength={60} aria-invalid={error ? true : undefined} onChange={(e) => setName(e.target.value)} />
          <Button contract="VIEW.save" primary onClick={() => void onSave()}>
            Save view
          </Button>
          <Button contract="VIEW.cancel" onClick={() => setNaming(false)}>
            Cancel
          </Button>
          {error ? <p className="field-error wrap">{error}</p> : null}
        </>
      ) : (
        <Button contract="VIEW.save" onClick={() => setNaming(true)}>
          Save this view
        </Button>
      )}
    </div>
  );
}

const REASONS: { value: SkipReason; label: string }[] = [
  { value: "wrong_fit", label: "Wrong fit" },
  { value: "bad_timing", label: "Bad timing" },
  { value: "already_talking", label: "Already talking" },
  { value: "other", label: "Other" },
];

export function BulkTriage({
  db,
  ctx,
  zone,
  nowMs,
  selected,
  names,
  onDone,
  onStatus,
}: {
  db: Db;
  ctx: ActionContext;
  zone: string;
  nowMs: () => number;
  selected: string[];
  names: Record<string, string>;
  onDone: () => void;
  onStatus: (m: string) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [step, setStep] = useState<"skip" | "estimate" | null>(null);
  const [reason, setReason] = useState<SkipReason>("wrong_fit");
  const [estimate, setEstimate] = useState<BulkResult["estimate"] | null>(null);
  const [refused, setRefused] = useState<{ id: string; reason: string }[]>([]);
  const menuId = useId();
  const reasonId = useId();
  const n = selected.length;

  const run = async (action: "later" | "skip" | "research_again", extra: { reason?: SkipReason; estimateSeen?: boolean } = {}) => {
    const { runBulk } = await import("@/lib/bulk/triage");
    setMenu(false);
    const r = await runBulk(db, ctx, { action, kind: "accounts", ids: selected, nowMs: nowMs(), zone, ...extra });
    if (!r.ok && r.code === "needs_estimate" && r.estimate) {
      setEstimate(r.estimate);
      setStep("estimate");
      return;
    }
    setStep(null);
    setEstimate(null);
    if (!r.ok) {
      onStatus(r.message ?? "Nothing was changed.");
      return;
    }
    const done = r.applied.length;
    const word = action === "later" ? "moved to Later" : action === "skip" ? "skipped" : "sent to research again";
    const notChanged = r.refused.length ? " Some rows were left as they were (listed below)." : "";
    onStatus(`${done} ${done === 1 ? "account" : "accounts"} ${word}.${notChanged}`);
    setRefused(r.refused);
    onDone();
  };

  if (n === 0 && refused.length === 0) return null;
  return (
    <div className="stack">
      {n > 0 ? (
        <div className="bulk-bar">
          <span>{n} selected</span>
          <Button contract="BULK.triage" ariaExpanded={menu} ariaControls={menuId} onClick={() => setMenu((m) => !m)}>
            Bulk actions
          </Button>
          {menu ? (
            <div id={menuId} role="menu" aria-label="Bulk actions" className="bulk-menu">
              <button type="button" role="menuitem" className="btn" data-contract="BULK.triage" onClick={() => void run("later")}>
                Later
              </button>
              <button type="button" role="menuitem" className="btn" data-contract="BULK.triage" onClick={() => (setMenu(false), setStep("skip"))}>
                Skip…
              </button>
              <button type="button" role="menuitem" className="btn" data-contract="BULK.triage" onClick={() => void run("research_again")}>
                Research again…
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
      {step === "skip" ? (
        <div className="bulk-bar">
          <label htmlFor={reasonId}>Reason for skipping</label>
          <select id={reasonId} value={reason} onChange={(e) => setReason(e.target.value as SkipReason)}>
            {REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          <Button contract="BULK.triage" primary onClick={() => void run("skip", { reason })}>
            Skip {n} {n === 1 ? "account" : "accounts"}
          </Button>
          <Button contract="BULK.triage.cancel" onClick={() => setStep(null)}>
            Cancel
          </Button>
        </div>
      ) : null}
      {step === "estimate" && estimate ? (
        <div className="bulk-bar">
          <p className="wrap">
            Research {estimate.accepted < estimate.requested ? `${estimate.accepted} of ${estimate.requested}` : estimate.accepted} accounts again. Estimated cost: up to{" "}
            {formatUsdUpTo(estimate.usd)} (our estimate). It counts against your daily limit.
          </p>
          {estimate.cappedReason ? <p className="wrap">{estimate.cappedReason}</p> : null}
          <Button contract="BULK.triage" primary onClick={() => void run("research_again", { estimateSeen: true })}>
            Start
          </Button>
          <Button contract="BULK.triage.cancel" onClick={() => (setStep(null), setEstimate(null))}>
            Cancel
          </Button>
        </div>
      ) : null}
      {refused.length > 0 ? (
        <div className="stack">
          <p className="wrap">
            {refused.length} {refused.length === 1 ? "row was" : "rows were"} not changed:
          </p>
          <ul>
            {refused.map((x) => (
              <li key={x.id} className="wrap">
                {names[x.id] ?? "An account"}: {x.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
