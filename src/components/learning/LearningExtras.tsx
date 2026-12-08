"use client";
/**
 * Accounts → Lessons, BP-28 (F-S7-06, F-S7-07, F-S7-08): improvement proposals (one per area per
 * week; Approve, Decline, Show the change, Why is this waiting, Copy this idea), the "What
 * changed" list, the per-variant detail, and the "What changed" badge a draft shows when it was
 * generated under an applied version. Only Approve and Decline change anything, both Owner only.
 */
import { useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { LearningExtrasView, ProposalCard, VariantRow } from "@/lib/app/learning-extras";
import type { WhatChangedBadge as Badge } from "@/lib/proposals/changelog";
import { Button } from "@/components/ds/Button";

let seq = 0;
const idem = (label: string) => `${label}-${++seq}-${crypto.randomUUID()}`;

const BUCKET: Record<string, string> = {
  features: "Features",
  processes: "Processes",
  research_methods: "Research methods",
  audits: "Audits",
  front_back_end: "Front and back end",
};

export function LearningExtras({ db, ctx, nowMs }: { db: Db; ctx: ActionContext; nowMs: () => number }) {
  const [view, setView] = useState<LearningExtrasView | null>(null);
  const [failed, setFailed] = useState(false);
  const load = async () => {
    try {
      const { loadLearningExtras } = await import("@/lib/app/learning-extras");
      const locale = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";
      setView(await loadLearningExtras(db, ctx.ws, { nowMs: nowMs(), locale }));
    } catch {
      setFailed(true);
    }
  };
  useEffect(() => {
    void load();
  }, [db, ctx.ws]);
  if (failed) return <p className="wrap">Suggestions couldn't be loaded. Reload to try again.</p>;
  if (!view) return null;
  return (
    <div className="stack">
      <section className="card" aria-labelledby="proposals-h">
        <h2 id="proposals-h">This week's suggestions</h2>
        {view.proposals.length ? (
          <div className="stack">
            {view.proposals.map((p) => (
              <ProposalItem key={p.id} p={p} db={db} ctx={ctx} nowMs={nowMs} onChanged={load} />
            ))}
          </div>
        ) : (
          <p className="wrap">No suggestions yet. They arrive on Fridays, one per area, once there is enough to learn from.</p>
        )}
      </section>
      <Changelog rows={view.changelog} />
      <Variants rows={view.variants} />
    </div>
  );
}

function ProposalItem({ p, db, ctx, nowMs, onChanged }: { p: ProposalCard; db: Db; ctx: ActionContext; nowMs: () => number; onChanged: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [why, setWhy] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const titleId = `proposal-${p.id}`;
  const queued = p.statusText?.startsWith("Queued behind") ?? false;
  const canDecide = ctx.role === "owner" && p.status === "proposed" && !queued;
  const approveOk = canDecide && p.applicable && (p.check?.approveEnabled ?? false);

  const approve = async () => {
    setBusy(true);
    const [{ approveProposal }, { runnerFor }] = await Promise.all([import("@/lib/proposals/store"), import("@/lib/app/learning-extras")]);
    const r = await approveProposal(db, ctx, { proposalId: p.id, nowMs: nowMs(), idempotencyId: idem("proposal.approve") }, { regression: runnerFor(p.title, { db, ws: ctx.ws, nowMs }) });
    setNote(r.ok ? "" : r.message);
    await onChanged();
    setBusy(false);
  };
  const decline = async () => {
    setBusy(true);
    const { declineProposal } = await import("@/lib/proposals/store");
    const r = await declineProposal(db, ctx, { proposalId: p.id, nowMs: nowMs(), idempotencyId: idem("proposal.decline") });
    setNote(r.ok ? "" : r.message);
    await onChanged();
    setBusy(false);
  };
  const copy = async () => {
    const { ideaText } = await import("@/lib/proposals/store");
    const text = await ideaText(db, ctx.ws, p.id);
    try {
      await navigator.clipboard.writeText(text);
      setNote("Copied. Nothing was changed in your workspace.");
    } catch {
      setNote("Copied to show below; your browser didn't allow the clipboard.");
      setOpen(true);
    }
  };

  return (
    <section className="card" role="region" aria-labelledby={titleId}>
      <h3 id={titleId} className="wrap">
        {p.title}
      </h3>
      <p className="wrap muted">
        {BUCKET[p.bucket] ?? p.bucket}
        {p.applicable ? "" : " · an idea to copy, never applied"}
      </p>
      {p.statusText ? <p className="wrap">{p.statusText}</p> : null}
      {p.check && !p.check.approveEnabled && p.check.reason ? <p className="wrap">{p.check.reason}</p> : null}
      {open ? (
        <div className="stack" id={`${titleId}-diff`}>
          <ul className="plain-list" aria-label="The change">
            {p.diff.map((d, i) => (
              <li key={i} className="wrap">
                {p.applicable ? (
                  <>
                    <span>{d.path}</span>: <span>{d.before}</span> → <span>{d.after}</span>
                  </>
                ) : (
                  <span>{d.after}</span>
                )}
              </li>
            ))}
          </ul>
          <ul className="plain-list" aria-label="Evidence">
            {p.evidence.map((e, i) => (
              <li key={i} className="wrap">
                {e.text}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {why ? <p className="wrap">One change at a time for the same part, so we can tell what worked. It starts when the current one is kept or undone.</p> : null}
      {note ? (
        <p className="wrap" role="status">
          {note}
        </p>
      ) : null}
      <div className="stack">
        <Button contract="PROPOSAL.diff" ariaExpanded={open} ariaControls={`${titleId}-diff`} onClick={() => setOpen((o) => !o)}>
          {open ? "Hide the change" : "Show the change"}
        </Button>
        {queued ? (
          <Button contract="PROPOSAL.queued" ariaExpanded={why} onClick={() => setWhy((w) => !w)}>
            Why is this waiting?
          </Button>
        ) : null}
        {p.applicable && p.status === "proposed" ? (
          <Button contract="PROPOSAL.approve" primary pendingUntilHydrated disabled={!approveOk || busy} onClick={() => void approve()}>
            Approve and try it
          </Button>
        ) : null}
        {!p.applicable && p.status === "proposed" ? (
          <Button contract="PROPOSAL.idea" onClick={() => void copy()}>
            Copy this idea
          </Button>
        ) : null}
        {canDecide ? (
          <Button contract="PROPOSAL.decline" disabled={busy} onClick={() => void decline()}>
            Decline
          </Button>
        ) : null}
      </div>
    </section>
  );
}

const shortDate = (iso: string) => {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const locale = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" }).format(ms);
};

function Changelog({ rows }: { rows: LearningExtrasView["changelog"] }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card" aria-labelledby="changelog-h">
      <h2 id="changelog-h">What changed</h2>
      <Button contract="CHANGELOG.open" ariaExpanded={open} ariaControls="changelog-list" onClick={() => setOpen((o) => !o)}>
        {open ? "Hide the changes" : "Show what changed"}
      </Button>
      {open ? (
        rows.length ? (
          <ul id="changelog-list" className="plain-list" aria-label="What changed">
            {rows.map((r) => (
              <li key={r.id} id={`change-${r.id}`} className="wrap">
                Version {r.version} · {shortDate(r.at)} · {r.reason}
              </li>
            ))}
          </ul>
        ) : (
          <p id="changelog-list" className="wrap">
            Nothing has changed yet.
          </p>
        )
      ) : null}
    </section>
  );
}

function Variants({ rows }: { rows: VariantRow[] }) {
  const [open, setOpen] = useState<VariantRow | null>(null);
  if (!rows.length) return null;
  return (
    <section className="card" aria-labelledby="variants-h">
      <h2 id="variants-h">Message variants</h2>
      <ul className="plain-list">
        {rows.map((v) => (
          <li key={`${v.variantId}-${v.segment}`} className="wrap">
            <Button contract="VARIANT.open" onClick={() => setOpen(v)}>
              {v.label}: {v.text}
            </Button>
          </li>
        ))}
      </ul>
      {open ? <VariantDialog v={open} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}

function VariantDialog({ v, onClose }: { v: VariantRow; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const pct = (x: number) => `${Math.round(x * 1000) / 10}%`;
  return (
    <dialog ref={ref} className="report-dialog" aria-labelledby="variant-h" onCancel={onClose}>
      <h2 id="variant-h">{v.label}</h2>
      <p className="wrap">Customer type: {v.segment}</p>
      <p className="wrap">
        {v.events} of {v.n} accounts replied with interest
      </p>
      {v.display === "too_early" ? (
        <p className="wrap">Too early to tell</p>
      ) : (
        <p className="wrap">
          {v.display === "percent_range" ? `About ${pct(v.mean)}; ` : ""}likely between {pct(v.low90)} and {pct(v.high90)} (90% range)
        </p>
      )}
      <Button contract="VARIANT.open" onClick={onClose}>
        Close
      </Button>
    </dialog>
  );
}

/** The "What changed" badge on a draft generated under an applied version (Today, BP-08's draft card). */
export function WhatChangedBadge({ badge }: { badge: Badge | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
  }, [open]);
  if (!badge) return null;
  return (
    <>
      <Button contract="BADGE.open" onClick={() => setOpen(true)}>
        What changed
      </Button>
      {open ? (
        <dialog ref={ref} className="report-dialog" aria-labelledby="badge-h" onCancel={() => setOpen(false)}>
          <h2 id="badge-h">What changed</h2>
          <p className="wrap">{badge.reason}</p>
          <a href={badge.href}>See it in the changelog</a>
          <Button contract="BADGE.open" onClick={() => setOpen(false)}>
            Close
          </Button>
        </dialog>
      ) : null}
    </>
  );
}
