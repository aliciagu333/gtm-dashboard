"use client";

/**
 * BP-27 pipeline extras on Meetings → Pipeline (lazy-loaded): the stage-pattern flag (Write the
 * playbook or Dismiss), the win/loss call prompt on each decided deal (five questions, Confirm or
 * Skip; a confirmed answer can open the rubric editor with a suggested ICP change), and the
 * objection log. Win/loss records and pattern flags are evaluated when the page opens.
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { WinLoss, WinLossKey } from "@/lib/pipeline/winloss";
import type { PatternFlag } from "@/lib/pipeline/stage-patterns";
import type { ObjectionEntry } from "@/lib/pipeline/objections";
import { WINLOSS_QUESTIONS } from "@/lib/pipeline/winloss";
import { PlainText } from "@/lib/ui/plain-text";
import { Button } from "../ds/Button";

type Clock = () => number;
const idem = (label: string) => `${label}:${crypto.randomUUID()}`;

export function PipelineExtras({ db, ctx, nowMs, playbookId, onStatus }: { db: Db; ctx: ActionContext; nowMs: Clock; playbookId: string | null; onStatus: (m: string) => void }) {
  const [flags, setFlags] = useState<PatternFlag[]>([]);
  const [records, setRecords] = useState<Array<WinLoss & { company: string }>>([]);
  const [objections, setObjections] = useState<ObjectionEntry[]>([]);
  const [playbook, setPlaybook] = useState<string | null>(playbookId);

  const reload = useCallback(async () => {
    const [wl, sp, ob] = await Promise.all([import("@/lib/pipeline/winloss"), import("@/lib/pipeline/stage-patterns"), import("@/lib/pipeline/objections")]);
    setFlags(await sp.listPatternFlags(db, ctx.ws));
    setRecords(await wl.listWinLoss(db, ctx.ws));
    setObjections(await ob.listObjections(db, ctx.ws));
  }, [db, ctx.ws]);

  useEffect(() => {
    void (async () => {
      // Evaluated when the page opens: win/loss records (day 30 → skipped) and stage patterns.
      const [wl, sp] = await Promise.all([import("@/lib/pipeline/winloss"), import("@/lib/pipeline/stage-patterns")]);
      await wl.runWinLossAtOpen(db, ctx.ws, nowMs());
      await sp.evaluateStagePatterns(db, ctx.ws, nowMs());
      await reload();
    })();
  }, [db, ctx.ws, nowMs, reload]);

  const onFlag = async (flag: PatternFlag, action: "write_playbook" | "dismiss") => {
    const m = await import("@/lib/pipeline/stage-patterns");
    const r = await m.actOnPatternFlag(db, ctx, { flagId: flag.id, action, idempotencyId: idem("pattern") });
    if (!r.ok) return onStatus(r.message);
    onStatus(action === "dismiss" ? m.STAGE_PATTERN_MESSAGES.dismissed : m.STAGE_PATTERN_MESSAGES.acted);
    if (action === "write_playbook") setPlaybook(flag.id);
    await reload();
  };

  return (
    <>
      {flags.map((f) => (
        <section key={f.id} aria-label="Stage pattern" className="card">
          <h2>Your deals follow the same stages</h2>
          <p className="wrap">{f.text}</p>
          <div className="stack">
            <Button contract="PATTERN.ack" primary onClick={() => void onFlag(f, "write_playbook")}>
              {f.actionLabel}
            </Button>
            <Button contract="PATTERN.ack" onClick={() => void onFlag(f, "dismiss")}>
              Dismiss
            </Button>
          </div>
        </section>
      ))}
      {playbook ? <Playbook db={db} ws={ctx.ws} flagId={playbook} /> : null}
      {records.length ? (
        <div>
          <h2>Win/loss calls</h2>
          {records.map((w) => (
            <WinLossCard key={w.dealId} db={db} ctx={ctx} w={w} nowMs={nowMs} onStatus={onStatus} onChanged={() => void reload()} />
          ))}
        </div>
      ) : null}
      {objections.length ? (
        <section aria-labelledby="objections-h" className="card">
          <h2 id="objections-h">Objections heard</h2>
          <ul>
            {objections.map((o) => (
              <li key={o.text} className="wrap">
                <PlainText>{o.text}</PlainText> <span className="muted">(seen {o.seen} {o.seen === 1 ? "time" : "times"})</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function Playbook({ db, ws, flagId }: { db: Db; ws: string; flagId: string }) {
  const [stages, setStages] = useState<Array<{ key: string; label: string }> | null>(null);
  useEffect(() => {
    void (async () => setStages((await (await import("@/lib/pipeline/stage-patterns")).playbookDraft(db, ws, flagId))?.stages ?? []))();
  }, [db, ws, flagId]);
  return (
    <section aria-labelledby="playbook-h" className="card">
      <h2 id="playbook-h">Your playbook draft</h2>
      <p className="wrap muted">Write down what works at each stage, so the next person can repeat it.</p>
      <ol>
        {(stages ?? []).map((s) => (
          <li key={s.key} className="wrap">
            {s.label}: what you say, what you send, and the exit signal for the next stage.
          </li>
        ))}
      </ol>
    </section>
  );
}

function WinLossCard({ db, ctx, w, nowMs, onStatus, onChanged }: { db: Db; ctx: ActionContext; w: WinLoss & { company: string }; nowMs: Clock; onStatus: (m: string) => void; onChanged: () => void }) {
  const [answers, setAnswers] = useState<Partial<Record<WinLossKey, string>>>(w.answers);
  const [error, setError] = useState<string | null>(null);
  const label = `Win/loss: ${w.company}`;
  const fieldId = (k: string) => `wl-${w.dealId}-${k}`;

  const onConfirm = async () => {
    const m = await import("@/lib/pipeline/winloss");
    const a = await m.answerWinLoss(db, ctx, { dealId: w.dealId, answers, idempotencyId: idem("wl-answer"), nowMs: nowMs() });
    if (!a.ok) return setError(a.message);
    const c = await m.confirmWinLoss(db, ctx, { dealId: w.dealId, idempotencyId: idem("wl-confirm"), nowMs: nowMs() });
    if (!c.ok) return setError(c.message);
    setError(null);
    onStatus(m.WINLOSS_MESSAGES.confirmed);
    onChanged();
  };
  const onSkip = async () => {
    const m = await import("@/lib/pipeline/winloss");
    const r = await m.skipWinLoss(db, ctx, { dealId: w.dealId, idempotencyId: idem("wl-skip"), nowMs: nowMs() });
    if (!r.ok) return setError(r.message);
    onStatus(m.WINLOSS_MESSAGES.skipped);
    onChanged();
  };
  const onApply = async () => {
    const r = await (await import("@/lib/pipeline/winloss")).applyWinLossToIcp(db, ctx, { dealId: w.dealId });
    window.location.assign(r.route);
  };

  return (
    <section aria-label={label} className="card">
      <h3>
        <PlainText>{w.company}</PlainText> ({w.result === "won" ? "won" : "lost"})
      </h3>
      {w.status === "skipped" ? (
        <p className="wrap muted">Win/loss: skipped.</p>
      ) : w.status === "confirmed" ? (
        <>
          <p className="wrap">Win/loss confirmed.</p>
          <ul>
            {WINLOSS_QUESTIONS.filter((q) => w.answers[q.key]).map((q) => (
              <li key={q.key} className="wrap">
                {q.text} <PlainText>{w.answers[q.key] ?? ""}</PlainText>
              </li>
            ))}
          </ul>
          {w.suggestion ? (
            <>
              <p className="wrap">{w.suggestion.text}</p>
              <Button contract="WINLOSS.icp" onClick={() => void onApply()}>
                Apply to ICP
              </Button>
            </>
          ) : null}
        </>
      ) : (
        <>
          <p className="wrap muted">A short call while it is fresh. Your answers change nothing until you confirm them.</p>
          {WINLOSS_QUESTIONS.map((q) => (
            <div key={q.key} className="field">
              <label htmlFor={fieldId(q.key)}>{q.text}</label>
              <textarea id={fieldId(q.key)} rows={2} maxLength={1000} value={answers[q.key] ?? ""} onChange={(e) => setAnswers({ ...answers, [q.key]: e.target.value })} />
            </div>
          ))}
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="stack">
            <Button contract="WINLOSS.answer" primary onClick={() => void onConfirm()}>
              Confirm answers
            </Button>
            <Button contract="WINLOSS.answer" onClick={() => void onSkip()}>
              Skip
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
