"use client";

/**
 * BP-18 Meetings → Pipeline (SCREENS_SPEC §5): the deal board with stage chips and counts, stalled
 * deals first with their named reasons, "Move to stage" as a menu (keyboard and pointer; no drag,
 * UI-76) with a status line and Undo, close as won or lost with a reason, and on won the proof
 * capture. Below it, the proof library with each customer's naming permission. Every change goes
 * through src/lib/pipeline/board.ts or src/lib/proof/library.ts (the action wrapper).
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { PlainText } from "@/lib/ui/plain-text";
import { Button } from "../ds/Button";
import type { Board, BoardDeal } from "@/lib/pipeline/board";
import type { ProofItem } from "@/lib/proof/library";

type Clock = () => number;

const STAGES: Array<[string, string]> = [
  ["discovery", "Discovery"],
  ["qualified", "Qualified"],
  ["evaluation", "Evaluation"],
  ["proposal", "Proposal"],
  ["won", "Won"],
  ["lost", "Lost"],
];
const OPEN = new Set(["discovery", "qualified", "evaluation", "proposal"]);
const WON: Array<[string, string]> = [["clear_value", "Clear value for them"], ["price_fit", "The price fit"], ["champion", "A strong champion"], ["speed", "We moved fast"], ["other", "Other"]];
const LOST: Array<[string, string]> = [["no_budget", "No budget"], ["no_need", "No real need"], ["bad_timing", "Bad timing"], ["chose_other", "Chose another option"], ["no_decision", "No decision"], ["not_a_fit", "Not a fit"], ["other", "Other"]];
const PERMS: Array<[string, string]> = [["named", "Name, logo and quote"], ["logo", "Logo and quote, no name in text"], ["anonymized", "Quote and number only, no name"], ["none", "Not for emails"]];
const label = (s: string) => STAGES.find(([v]) => v === s)?.[1] ?? s;

export function PipelineView({ db, ctx, nowMs, refreshKey }: { db: Db; ctx: ActionContext; nowMs: Clock; refreshKey: number }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [status, setStatus] = useState<{ text: string; undo?: () => void } | null>(null);
  const [proofFor, setProofFor] = useState<string | null>(null);
  const [proof, setProof] = useState<ProofItem[] | null>(null);

  const reload = useCallback(async () => {
    const b = await import("@/lib/pipeline/board");
    setBoard(await b.loadBoard(db, ctx.ws, { nowMs: nowMs() }));
    const hasProof = (await db.query<{ ok: boolean }>("select to_regclass('proof_items') is not null as ok")).rows[0]?.ok;
    setProof(hasProof ? await (await import("@/lib/proof/library")).listProof(db, ctx.ws) : null);
  }, [db, ctx.ws, nowMs]);
  // UI-06: the Meetings page bumps refreshKey after each reply and booking check.
  useEffect(() => {
    void reload();
  }, [reload, refreshKey]);

  const move = async (d: BoardDeal, to: string) => {
    const b = await import("@/lib/pipeline/board");
    const r = await b.moveDeal(db, ctx, { dealId: d.dealId, stage: to, nowMs: nowMs() });
    if (!r.ok) return setStatus({ text: r.message });
    const from = r.data!.from;
    setStatus({
      text: `${d.company} moved to ${label(to)}.`,
      undo: () =>
        void (async () => {
          const u = await b.moveDeal(db, ctx, { dealId: d.dealId, stage: from, nowMs: nowMs() });
          setStatus({ text: u.ok ? `${d.company} moved back to ${label(from)}.` : u.message });
          await reload();
        })(),
    });
    await reload();
  };

  const shown = board ? board.deals.filter((d) => !stage || d.stage === stage) : [];
  return (
    <section aria-labelledby="pipeline-h">
      <h2 id="pipeline-h">Pipeline</h2>
      <div className="stack" role="group" aria-label="Filter by stage">
        <button type="button" className="btn" data-contract="PIPE.filter.stage" aria-pressed={stage === null} onClick={() => setStage(null)}>
          All ({board?.deals.length ?? 0})
        </button>
        {STAGES.map(([v, l]) => (
          <button key={v} type="button" className="btn" data-contract="PIPE.filter.stage" aria-pressed={stage === v} onClick={() => setStage(v)}>
            {l} ({board?.counts[v] ?? 0})
          </button>
        ))}
      </div>
      {status ? (
        <p className="wrap" role="status">
          {status.text}{" "}
          {status.undo ? (
            <button type="button" className="btn" onClick={status.undo}>
              Undo
            </button>
          ) : null}
        </p>
      ) : null}
      {!board ? (
        <p className="wrap">Loading the pipeline…</p>
      ) : shown.length === 0 ? (
        <p className="wrap">{stage ? `No deals at ${label(stage)}.` : "No deals yet. A meeting outcome confirmed as qualified starts one."}</p>
      ) : (
        <ul className="plain-list">
          {shown.map((d) => (
            <DealCard key={d.dealId} d={d} db={db} ctx={ctx} nowMs={nowMs} onMove={(to) => void move(d, to)} onClosed={(won) => {
              setStatus({ text: `${d.company} closed as ${won ? "won" : "lost"}.` });
              if (won) setProofFor(d.company);
              void reload();
            }} />
          ))}
        </ul>
      )}
      {proofFor !== null || proof !== null ? (
        <ProofLibrary db={db} ctx={ctx} nowMs={nowMs} items={proof} customer={proofFor} onSaved={() => {
          setProofFor(null);
          void reload();
        }} />
      ) : null}
    </section>
  );
}

function DealCard({ d, db, ctx, nowMs, onMove, onClosed }: { d: BoardDeal; db: Db; ctx: ActionContext; nowMs: Clock; onMove: (to: string) => void; onClosed: (won: boolean) => void }) {
  const [closing, setClosing] = useState<"won" | "lost" | null>(null);
  const [reason, setReason] = useState("");
  const [closeDate, setCloseDate] = useState(d.closeDate ?? "");
  const [error, setError] = useState<string | null>(null);
  const id = d.dealId.slice(0, 8);
  const close = async () => {
    const r = await (await import("@/lib/pipeline/board")).closeDeal(db, ctx, { dealId: d.dealId, outcome: closing!, reason: reason || null, nowMs: nowMs() });
    if (!r.ok) return setError(r.message);
    setError(null);
    onClosed(closing === "won");
  };
  const saveDate = async () => {
    if (!closeDate || closeDate === d.closeDate) return;
    const r = await (await import("@/lib/pipeline/board")).setCloseDate(db, ctx, { dealId: d.dealId, closeDate, nowMs: nowMs() });
    setError(r.ok ? null : r.message);
  };
  return (
    <li className="card" aria-label={`Deal: ${d.company}`}>
      <p className="wrap">
        <strong>
          <PlainText>{d.company}</PlainText>
        </strong>{" "}
        · {label(d.stage)}
        {d.amountEst !== null ? ` · about ${d.amountEst.toLocaleString()}` : ""}
      </p>
      {d.flags.map((f) => (
        <p key={f.reason} className="wrap">
          {f.text}
        </p>
      ))}
      {OPEN.has(d.stage) ? (
        <>
          <div className="field">
            <label htmlFor={`move-${id}`}>Move to stage</label>
            <select id={`move-${id}`} data-contract="PIPE.move" value={d.stage} onChange={(e) => onMove(e.target.value)}>
              {STAGES.filter(([v]) => OPEN.has(v)).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`close-date-${id}`}>Expected close date</label>
            <input id={`close-date-${id}`} type="date" value={closeDate} onChange={(e) => setCloseDate(e.target.value)} onBlur={() => void saveDate()} />
          </div>
          <div className="stack">
            <Button contract="PIPE.close" ariaExpanded={closing === "won"} onClick={() => setClosing(closing === "won" ? null : "won")}>
              Close as won
            </Button>
            <Button contract="PIPE.close" ariaExpanded={closing === "lost"} onClick={() => setClosing(closing === "lost" ? null : "lost")}>
              Close as lost
            </Button>
          </div>
          {closing ? (
            <div className="field">
              <label htmlFor={`reason-${id}`}>{closing === "won" ? "Why did you win?" : "Why was it lost?"}</label>
              <select id={`reason-${id}`} value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Pick a reason</option>
                {(closing === "won" ? WON : LOST).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
              <Button contract="PIPE.close" primary onClick={() => void close()}>
                {closing === "won" ? "Save as won" : "Save as lost"}
              </Button>
            </div>
          ) : null}
        </>
      ) : null}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </li>
  );
}

function ProofLibrary({ db, ctx, nowMs, items, customer, onSaved }: { db: Db; ctx: ActionContext; nowMs: Clock; items: ProofItem[] | null; customer: string | null; onSaved: () => void }) {
  const [name, setName] = useState(customer ?? "");
  const [metric, setMetric] = useState("");
  const [quote, setQuote] = useState("");
  const [perm, setPerm] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setName(customer ?? ""), [customer]);
  if (items === null) return <p className="wrap muted">The proof library arrives with the account page update.</p>;
  const save = async () => {
    const r = await (await import("@/lib/proof/library")).saveProof(db, ctx, { customerName: name, outcomeMetric: metric, quote, permission: perm || null, idempotencyId: `proof.save:${nowMs()}` });
    if (!r.ok) return setError(r.message);
    setError(null);
    setMetric("");
    setQuote("");
    setPerm("");
    onSaved();
  };
  const setPermission = async (p: ProofItem, to: string) => {
    const r = await (await import("@/lib/proof/library")).setProofPermission(db, ctx, { proofId: p.id, permission: to, nowMs: nowMs() });
    setError(r.ok ? null : r.message);
    onSaved();
  };
  return (
    <section aria-labelledby="proof-h">
      <h2 id="proof-h">Proof library</h2>
      <p className="wrap muted">Drafts only use a customer&rsquo;s name, logo or quote as far as you allow here.</p>
      <div className="card" aria-label="Add proof">
        <div className="field">
          <label htmlFor="proof-name">Customer</label>
          <input id="proof-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="proof-metric">Outcome</label>
          <input id="proof-metric" value={metric} onChange={(e) => setMetric(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="proof-quote">Quote (optional)</label>
          <input id="proof-quote" value={quote} onChange={(e) => setQuote(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="proof-perm">What emails may show</label>
          <select id="proof-perm" value={perm} onChange={(e) => setPerm(e.target.value)}>
            <option value="">Pick one</option>
            {PERMS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
        <Button contract="PROOF.save" primary onClick={() => void save()}>
          Save proof
        </Button>
      </div>
      <ul className="plain-list">
        {items.map((p) => (
          <li key={p.id} className="card">
            <p className="wrap">
              <PlainText>{p.customerName ?? "A customer"}</PlainText>: <PlainText>{p.outcomeMetric}</PlainText>
            </p>
            <div className="field">
              <label htmlFor={`perm-${p.id.slice(0, 8)}`}>What emails may show</label>
              <select id={`perm-${p.id.slice(0, 8)}`} data-contract="PROOF.permission" value={p.permission} onChange={(e) => void setPermission(p, e.target.value)}>
                {PERMS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
