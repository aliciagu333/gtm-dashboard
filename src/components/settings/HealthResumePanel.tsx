"use client";

/**
 * Settings → Sending health: a mailbox paused by the health guard (BP-13, F-S4-11, GC-E3;
 * contract row HEALTH.resume). Only the Owner's own press, after every item of "Before you
 * resume", lifts the pause (resumeAfterHealth, through the action wrapper); sending restarts at
 * the start of the ramp. Shows nothing while no mailbox is paused for health.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { Button } from "@/components/ds/Button";
import { HEALTH_RESUME_CHECKLIST, resumeAfterHealth } from "@/lib/health/guard";

interface Paused {
  id: string;
  address: string;
}

const REASON: Record<string, string> = {
  bounce: "too many emails bounced",
  complaint: "too many replies looked like spam complaints",
};

export function HealthResumePanel({ db, ctx, nowMs }: { db: Db; ctx: ActionContext; nowMs: () => number }) {
  const [paused, setPaused] = useState<Array<Paused & { metric: string | null }> | null>(null);
  const [checked, setChecked] = useState<Record<string, string[]>>({});
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  const load = useCallback(async () => {
    const r = await db.query<{ id: string; address: string; metric: string | null }>(
      `select m.id, coalesce(m.from_address, m.address) as address,
              (select h.metric from health_events h where h.scope_id::text = m.id::text and h.action = 'pause' order by h.created_at desc limit 1) as metric
         from mailboxes m where m.workspace_id = $1 and m.paused_reason = 'health' order by m.created_at, m.id`,
      [ctx.ws],
    );
    setPaused(r.rows);
  }, [db, ctx.ws]);
  useEffect(() => {
    void load();
  }, [load]);

  const toggle = (mailboxId: string, id: string, on: boolean) =>
    setChecked((c) => {
      const cur = new Set(c[mailboxId] ?? []);
      if (on) cur.add(id);
      else cur.delete(id);
      return { ...c, [mailboxId]: [...cur] };
    });

  const resume = async (mailboxId: string) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await resumeAfterHealth(db, { ws: ctx.ws, role: ctx.role, actorId: ctx.actorId ?? null, actorKind: "user" }, { mailboxId, checklist: checked[mailboxId] ?? [] }, nowMs());
      if (!r.ok) {
        setError(r.message);
        return;
      }
      setError(null);
      const cap = await db.query<{ cap: number }>("select daily_cap::int as cap from mailboxes where id = $1", [mailboxId]);
      setDone(`Sending resumed at ${Number(cap.rows[0]?.cap ?? 10)} a day. It rises slowly while your bounces stay low.`);
      await load();
    } finally {
      busy.current = false;
    }
  };

  if (!paused || (paused.length === 0 && !done)) return null;
  return (
    <section aria-labelledby="health-h" id="sending-health">
      <h2 id="health-h">Sending health</h2>
      {paused.map((m) => {
        const mine = checked[m.id] ?? [];
        const all = HEALTH_RESUME_CHECKLIST.every((c) => mine.includes(c.id));
        const groupId = `health-check-${m.id}`;
        return (
          <div key={m.id} className="stack">
            <p className="wrap">{`Sending from ${m.address} is paused: ${REASON[m.metric ?? ""] ?? "its sending health dropped"}. Nothing is sent from it until you resume.`}</p>
            <fieldset className="stack" aria-labelledby={`${groupId}-h`}>
              <legend id={`${groupId}-h`}>Before you resume</legend>
              {HEALTH_RESUME_CHECKLIST.map((c) => (
                <label key={c.id} className="field field-inline">
                  <input type="checkbox" checked={mine.includes(c.id)} onChange={(e) => toggle(m.id, c.id, e.target.checked)} />
                  <span className="wrap">{c.label}</span>
                </label>
              ))}
            </fieldset>
            <div className="action-row">
              <Button contract="HEALTH.resume" primary disabled={!all} onClick={() => void resume(m.id)}>
                Resume sending
              </Button>
            </div>
          </div>
        );
      })}
      {error ? <p className="field-error wrap">{error}</p> : null}
      {done ? (
        <p className="wrap" role="status">
          {done}
        </p>
      ) : null}
    </section>
  );
}
