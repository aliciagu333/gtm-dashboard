"use client";

/**
 * Today's header (SCREENS_SPEC §1.1, style-preview-v11): the date eyebrow, the stage chip that
 * opens Settings → Basics → Stage, and the goal meter against the workspace's goal (3 when none
 * is set): pre-seed counts commitments this month (confirmed outcomes with a ladder rung, the
 * 'commitment' learning events), seed and Series A+ meetings this week (SCREENS_SPEC §1, D247).
 * Read-only: it shows numbers the database already holds and changes nothing (D243).
 */
import { useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";

type Stage = "pre_seed" | "seed" | "series_a_plus";
const STAGE_WORD: Record<Stage, string> = { pre_seed: "Pre-seed", seed: "Seed", series_a_plus: "Series A+" };

interface Goal {
  stage: Stage | null;
  goal: number;
  done: number;
}

export function TodayHeader({ db, ws, nowMs, zone }: { db: Db; ws: string; nowMs: () => number; zone: string }) {
  const [g, setG] = useState<Goal | null>(null);
  useEffect(() => {
    let off = false;
    void (async () => {
      try {
        const w = await db.query<{ stage: Stage | null; goal: number | null }>(
          "select current_stage as stage, weekly_goal as goal from workspaces where id = $1",
          [ws],
        );
        const stage = w.rows[0]?.stage ?? null;
        // Pre-seed: this month's commitments; otherwise this week's meetings (Monday to Sunday).
        // Both in the founder's zone, from the app clock (CC-25).
        const m =
          stage === "pre_seed"
            ? await db.query<{ n: number }>(
                `with w as (select date_trunc('month', to_timestamp($2::float8 / 1000) at time zone $3) at time zone $3 as s)
                 select count(*)::int as n from events, w where workspace_id = $1 and type = 'commitment'
                   and at >= w.s and at < (w.s at time zone $3 + interval '1 month') at time zone $3`,
                [ws, nowMs(), zone],
              )
            : await db.query<{ n: number }>(
                `with w as (select date_trunc('week', to_timestamp($2::float8 / 1000) at time zone $3) at time zone $3 as s)
                 select count(*)::int as n from meetings, w where workspace_id = $1 and starts_at >= w.s and starts_at < w.s + interval '7 days'
                   and status in ('booked','rescheduled','held','outcome_confirmed')`,
                [ws, nowMs(), zone],
              );
        if (!off) setG({ stage, goal: Math.max(1, Number(w.rows[0]?.goal ?? 3)), done: Number(m.rows[0]?.n ?? 0) });
      } catch {
        if (!off) setG(null);
      }
    })();
    return () => {
      off = true;
    };
  }, [db, ws, nowMs, zone]);

  const date = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "long", day: "numeric", month: "long" }).format(nowMs());
  const filled = g ? Math.min(g.done, g.goal) : 0;
  const label = g?.stage === "pre_seed" ? "Commitments this month" : "Meetings this week";
  return (
    <header className="today-top">
      <div className="today-top-main">
        <p className="eyebrow">{date}</p>
        {g?.stage ? (
          <a className="stage-chip" href="/settings#stage">
            {STAGE_WORD[g.stage]} <span className="stage-chip-change">· change</span>
          </a>
        ) : null}
      </div>
      {g ? (
        <div className="goal" role="group" aria-label={`${label}: ${g.done} of ${g.goal}`}>
          <span className="eyebrow">{label}</span>
          <div className="goal-row">
            <span className="meter" aria-hidden="true">
              {Array.from({ length: g.goal }, (_, i) => (
                <b key={i} className={i < filled ? "on" : undefined} />
              ))}
            </span>
            <span className="goal-val num">
              {g.done} / {g.goal}
            </span>
          </div>
        </div>
      ) : (
        <div className="goal goal-pending" aria-hidden="true" />
      )}
    </header>
  );
}
