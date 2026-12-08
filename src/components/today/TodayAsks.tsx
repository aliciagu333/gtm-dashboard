"use client";

/**
 * Today -> Agent asks (BP-08, TODAY.ask.answer, SCREENS_SPEC §1): at most 5 open questions a day.
 * Answering closes the card and saves the answer; an expired ask takes its safe default, which is
 * never "send" (src/lib/jobs/questions.ts).
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import { AgentQuestion } from "@/components/ds/AgentQuestion";
import { MAX_ASKS_PER_DAY } from "@/lib/today/sections";

interface Ask {
  id: string;
  question: string;
  options: { id: string; label: string }[];
}

export function TodayAsks({ db, ws, nowMs }: { db: Db; ws: string; nowMs: () => number }) {
  const [asks, setAsks] = useState<Ask[]>([]);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { expireQuestions } = await import("@/lib/jobs/questions");
    await expireQuestions(db, nowMs());
    const r = await db.query<Ask>(
      `select id, question, options from agent_questions
        where status = 'open' and (unlocks is null or unlocks not like 'dedupe:%')
        order by created_at limit $1`,
      [MAX_ASKS_PER_DAY],
    );
    setAsks(r.rows);
  }, [db, nowMs]);

  useEffect(() => {
    void load();
  }, [load]);

  if (asks.length === 0) return status ? <p role="status">{status}</p> : null;
  const q = asks[0];
  return (
    <AgentQuestion
      question={q}
      status={status}
      contract="TODAY.ask.answer"
      onAnswer={(choice) => {
        void (async () => {
          const { answerQuestion } = await import("@/lib/jobs/questions");
          const r = await answerQuestion(db, { ws, id: q.id, choice });
          setStatus(r.ok ? "Thanks — saved." : "That question already closed.");
          await load();
        })();
      }}
    />
  );
}
