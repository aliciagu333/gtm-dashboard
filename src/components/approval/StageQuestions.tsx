"use client";

/**
 * "Keep or redraft for {stage}?" (BP-09, D104). One question per active approved account after a
 * stage switch. Keep changes nothing; Redraft writes new drafts that need approval again (it uses
 * the founder's AI key); unanswered questions keep the approved text when they expire.
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { AgentCall } from "@/lib/agents/writer";
import { subscribeChanges } from "@/lib/db/changes";
import { Button } from "@/components/ds/Button";

interface Q {
  id: string;
  question: string;
  options: Array<{ id: string; label: string }>;
}

export function StageQuestions({ db, ws, ctx, nowMs, getCall }: { db: Db; ws: string; ctx: ActionContext; nowMs: () => number; getCall?: () => Promise<AgentCall | null> }) {
  const [qs, setQs] = useState<Q[]>([]);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await db.query<Q>(
      `select id, question, options from agent_questions
        where workspace_id = $1 and status = 'open' and question like 'Keep or redraft for %' order by created_at, id`,
      [ws],
    );
    setQs(r.rows);
  }, [db, ws]);

  useEffect(() => {
    void load();
    return subscribeChanges(() => void load());
  }, [load]);

  const answer = async (q: Q, choice: "keep" | "redraft") => {
    const { answerKeepOrRedraft } = await import("@/lib/approval/stage-switch");
    const call = choice === "redraft" ? ((await getCall?.()) ?? undefined) : undefined;
    const r = await answerKeepOrRedraft(db, { ...ctx, actorKind: "user", gesture: "click", session: null }, { questionId: q.id, choice, call, nowMs: nowMs() });
    setStatus(r.ok ? (choice === "keep" ? "Kept. The approved emails keep going." : "New drafts written. They need your approval.") : r.message);
    await load();
  };

  if (qs.length === 0 && !status) return null;
  return (
    <section aria-label="Stage switch questions" className="stack">
      {qs.map((q) => (
        <div key={q.id} data-contract="STAGE.keep_redraft" role="group" aria-label={q.question} className="stack">
          <p className="wrap">{q.question}</p>
          <div className="deck-card-actions">
            {q.options.map((o) => (
              <Button key={o.id} contract="STAGE.keep_redraft" onClick={() => void answer(q, o.id === "redraft" ? "redraft" : "keep")}>
                {o.label}
              </Button>
            ))}
          </div>
        </div>
      ))}
      {status ? <p className="wrap" aria-live="polite">{status}</p> : null}
    </section>
  );
}
