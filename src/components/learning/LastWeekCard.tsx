"use client";
/**
 * Today → "Last week" card (BP-19, LEARNING §4, D544). Friday to Monday it asks "Did last week's
 * change work?" with the change in counts and its label, Keep (LESSON.keep) and Undo
 * (LESSON.undo) for the Owner, up to 3 lessons, this week's plan linking to Today, the
 * complaints line and the north-star tile. Accepting the plan never approves a send.
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { LastWeekView } from "@/lib/app/learning-view";
import { Button } from "@/components/ds/Button";
import { LessonItem, lessonLabel } from "./LessonItem";
import { NorthStarTile } from "./NorthStarTile";

const STATUS_WORDS: Record<string, string> = {
  canary: "Being tried on a small share of new sequences.",
  kept: "Kept. It now applies to all new sequences.",
  undone: "Undone. The earlier version is back.",
  rolled_back: "Undone automatically: it looked worse.",
};

let seq = 0;
const idem = (label: string) => `${label}-${++seq}-${crypto.randomUUID()}`;

export function LastWeekCard({
  db,
  ws,
  role,
  nowMs,
  zone,
  force,
}: {
  db: Db;
  ws: string;
  role: ActionContext["role"];
  nowMs: () => number;
  zone: string;
  force: boolean;
}) {
  const [data, setData] = useState<LastWeekView | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const locale = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";

  const load = useCallback(async () => {
    const { loadLastWeek } = await import("@/lib/app/learning-view");
    setData(await loadLastWeek(db, ws, { nowMs: nowMs(), tz: zone, locale, force }));
  }, [db, ws, nowMs, zone, locale, force]);

  useEffect(() => {
    load().catch(() => setData(null));
  }, [load]);

  const decide = async (kind: "keep" | "undo") => {
    const change = data?.card.change;
    if (!change || busy) return;
    setBusy(true);
    try {
      const { keepLesson, undoLesson } = await import("@/lib/learning/canary");
      const ctx: ActionContext = { role, ws, actorId: null };
      const act = kind === "keep" ? keepLesson : undoLesson;
      const r = await act(db, ctx, { lessonId: change.id, idempotencyId: idem(`lesson.${kind}`) });
      setStatus(r.ok ? (kind === "keep" ? "Kept." : "Undone.") : r.message);
      await load();
    } finally {
      setBusy(false);
    }
  };

  if (!data || !data.card.visible) return null;
  const { card, north } = data;
  const change = card.change;
  const open = change && (change.status === "canary" || change.status === "proposed");
  return (
    <section className="card last-week" aria-labelledby="last-week-h">
      <h2 id="last-week-h">Last week</h2>
      <h3>{"Did last week's change work?"}</h3>
      {change ? (
        <>
          <p className="wrap">
            {change.sentence} <span className="muted">{lessonLabel(change)}</span>
          </p>
          {change.suggestion ? <p className="wrap muted">The change: {change.suggestion}.</p> : null}
          <p className="wrap">{STATUS_WORDS[change.status] ?? ""}</p>
          {(open || change.status === "kept") && role === "owner" ? (
            <div className="chip">
              {open ? (
                <Button contract="LESSON.keep" primary disabled={busy} onClick={() => void decide("keep")}>
                  Keep
                </Button>
              ) : null}
              <Button contract="LESSON.undo" disabled={busy} onClick={() => void decide("undo")}>
                Undo
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <p className="wrap">No change was tried last week.</p>
      )}
      <p className="status-line" role="status" aria-live="polite">
        {status}
      </p>

      <h3>Lessons</h3>
      {card.lessons.length ? (
        <ul className="plain-list">
          {card.lessons.map((l) => (
            <LessonItem key={l.id} lesson={l} />
          ))}
        </ul>
      ) : (
        <p className="wrap">Too early to tell: nothing new this week.</p>
      )}

      <h3>This week</h3>
      <p className="wrap">{card.plan}</p>
      <p>
        <a href="/">{"This week's plan"}</a>
      </p>
      <p className="wrap muted">{card.complaints}</p>

      <NorthStarTile north={north} />
    </section>
  );
}
