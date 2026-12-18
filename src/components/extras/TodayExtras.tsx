"use client";

/**
 * Today extras (BP-24): the guided first week (F-S1-09), tip of the day (F-S1-14) and the review
 * helpers (F-S3-08 estimate, F-S3-12 Rejected, F-S3-13b review health). Each part reads the local
 * database and hides itself when it has nothing to show; every change goes through an action.
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { GuideState } from "@/lib/guide/week";
import type { TodayTip } from "@/lib/tips/today";
import type { RejectedItem, RejectReason, ReviewHealth } from "@/lib/review/history";
import { REASON_LABELS, REJECT_REASONS } from "@/lib/review/history";
import { nowMs } from "@/lib/clock";
import { NameText } from "../ds/NameText";

const ctxOf = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
const idem = (k: string) => `${k}:${nowMs()}`;

export function GuidePanel({ db, ws }: { db: Db; ws: string }) {
  const [state, setState] = useState<GuideState | null>(null);
  const [status, setStatus] = useState("");
  const load = useCallback(async () => setState(await (await import("@/lib/guide/week")).guideState(db, ws, { nowMs: nowMs() })), [db, ws]);
  useEffect(() => {
    void load();
  }, [load]);
  if (!state || state.hidden) return null;
  const done = async () => {
    if (!state.today) return;
    const g = await import("@/lib/guide/week");
    const r = await g.completeGuideTask(db, ctxOf(ws), { taskId: state.today.id, idempotencyId: idem("guide"), nowMs: nowMs() });
    setStatus(r.ok ? "Saved. Your next task shows tomorrow." : r.message);
    await load();
  };
  const hide = async () => {
    const r = await (await import("@/lib/guide/week")).hideGuide(db, ctxOf(ws), { idempotencyId: idem("guide-hide") });
    if (r.ok) setState({ ...state, hidden: true });
    else setStatus(r.message);
  };
  const total = 7;
  return (
    <section className="card" aria-labelledby="week-h">
      <h2 id="week-h">Your first week</h2>
      <p className="muted">
        {state.done.length} of {total} done
      </p>
      {state.today ? (
        <>
          <p className="wrap">
            Day {state.day}: <a href={state.today.href}>{state.today.title}</a>
          </p>
          <div className="action-row">
            <button type="button" className="btn btn-primary" data-contract="WEEK.task" onClick={() => void done()}>
              Mark as done
            </button>
            <button type="button" className="btn" data-contract="WEEK.dismiss" onClick={() => void hide()}>
              Hide guide
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="wrap">{state.done.length >= total ? "You finished the first week." : "Today's task is done. The next one shows tomorrow."}</p>
          <div className="action-row">
            <button type="button" className="btn" data-contract="WEEK.dismiss" onClick={() => void hide()}>
              Hide guide
            </button>
          </div>
        </>
      )}
      {status ? (
        <p role="status" className="note wrap">
          {status}
        </p>
      ) : null}
    </section>
  );
}

export function TipCard({ db, ws }: { db: Db; ws: string }) {
  const [tip, setTip] = useState<TodayTip | null>(null);
  const [off, setOff] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    void (async () => setTip(await (await import("@/lib/tips/today")).todayTip(db, ws, { nowMs: nowMs() })))();
  }, [db, ws]);
  if (off) {
    return (
      <p role="status" className="note wrap">
        Tips are off. Turn them back on in Settings.
      </p>
    );
  }
  if (!tip) return null;
  const turnOff = async () => {
    const r = await (await import("@/lib/tips/today")).setTipsEnabled(db, ctxOf(ws), { enabled: false, idempotencyId: idem("tips-off") });
    if (r.ok) setOff(true);
    else setError(r.message);
  };
  return (
    <section className="tip-day" aria-labelledby="tip-h">
      <span className="bulb" aria-hidden="true">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z" />
        </svg>
      </span>
      <div className="tip-body">
        <h2 id="tip-h" className="tip-title">
          Tip of the day.
        </h2>{" "}
        <p className="wrap">
          {tip.needsYouType === "replies" && tip.personName ? (
            <>
              <NameText text={tip.personName} /> replied.{" "}
            </>
          ) : null}
          {tip.tip.text}
        </p>
      </div>
      <div className="tip-actions">
        <a className="src-chip" href={tip.tip.url} target="_blank" rel="noopener noreferrer" data-contract="TIP.source">
          {tip.tip.sourceLabel} · {tip.tip.date.slice(0, 7)}
        </a>
        <button type="button" className="btn btn-sm" data-contract="TIP.off" onClick={() => void turnOff()}>
          Turn off tips
        </button>
      </div>
      {error ? (
        <p role="alert" className="notice wrap">
          {error}
        </p>
      ) : null}
    </section>
  );
}

export function ReviewHelpers({ db, ws }: { db: Db; ws: string }) {
  const [health, setHealth] = useState<ReviewHealth | null>(null);
  const [rejected, setRejected] = useState<RejectedItem[]>([]);
  const [reason, setReason] = useState<RejectReason | "">("");
  const [estimate, setEstimate] = useState<string | null>(null);
  useEffect(() => {
    void (async () => {
      const h = await import("@/lib/review/history");
      const hp = await h.reviewHealth(db, ws, { viewerRole: "owner", viewerIsSubject: true, nowMs: nowMs() });
      setHealth(hp);
      setRejected(await h.listRejected(db, ws, {}));
      const pending = await (await import("@/lib/tips/today")).needsYouCounts(db, ws, nowMs());
      if (hp && (pending.approve ?? 0) > 0) {
        const { reviewEstimate } = await import("@/lib/review/estimate");
        setEstimate(reviewEstimate({ pending: pending.approve ?? 0, recentSeconds: [hp.secondsPerReview] }).label);
      }
    })();
  }, [db, ws]);
  useEffect(() => {
    void (async () => setRejected(await (await import("@/lib/review/history")).listRejected(db, ws, reason ? { reason } : {})))();
  }, [db, ws, reason]);
  if (!health && rejected.length === 0 && !reason) return null;
  return (
    <section className="card" aria-labelledby="review-help-h">
      <h2 id="review-help-h">Your reviews</h2>
      {estimate ? <p className="wrap">{estimate}</p> : null}
      {health ? (
        <div data-contract="HEALTH.panel">
          <p className="wrap">
            Last 30 days: {health.acceptPct}% approved as written, {health.editPct}% edited, {health.rejectPct}% rejected; about{" "}
            {Math.round(health.secondsPerReview)} seconds per review.
          </p>
          <p className="note">{health.whoCanSee}</p>
        </div>
      ) : null}
      <h3>Rejected</h3>
      <label className="field" htmlFor="rejected-reason">
        Reason
        <select id="rejected-reason" data-contract="REJECTED.filter" value={reason} onChange={(e) => setReason(e.target.value as RejectReason | "")}>
          <option value="">All reasons</option>
          {REJECT_REASONS.map((r) => (
            <option key={r} value={r}>
              {REASON_LABELS[r]}
            </option>
          ))}
        </select>
      </label>
      {rejected.length === 0 ? (
        <p className="muted">No rejected drafts for this reason.</p>
      ) : (
        <ul className="plain-list">
          {rejected.map((r) => (
            <li key={`${r.subjectId}-${r.atMs}`}>{REASON_LABELS[r.reason]}</li>
          ))}
        </ul>
      )}
      <p className="note wrap">Rejected drafts are kept, so the agent learns from them.</p>
    </section>
  );
}
