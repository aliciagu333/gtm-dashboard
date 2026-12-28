"use client";
/**
 * Accounts → Lessons (LESSONS.tab) and the decision-rule prompts (STAGE_PLAYBOOKS §7, LEARNING
 * §5). Each prompt shows its sentence, its source ("our estimate" or "your setting") and one
 * button per choice (RULE.prompt.act). Acting records the founder's choice and applies nothing.
 */
import { useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { LessonsView } from "@/lib/app/learning-view";
import type { LessonView } from "@/lib/learning/weekly";
import { Button } from "@/components/ds/Button";
import { LessonItem } from "./LessonItem";

let seq = 0;
const idem = (label: string) => `${label}-${++seq}-${crypto.randomUUID()}`;

export async function loadLessonsView(db: Db, ws: string, nowMs: () => number, zone: string): Promise<LessonsView> {
  const { loadLessons } = await import("@/lib/app/learning-view");
  const locale = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";
  return loadLessons(db, ws, { nowMs: nowMs(), tz: zone, locale });
}

export function Suggestions({
  db,
  ctx,
  view,
  onChanged,
}: {
  db: Db;
  ctx: ActionContext;
  view: LessonsView;
  onChanged: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  if (!view.prompts.length) return null;
  const act = async (p: LessonView, choice: string) => {
    const { actOnRulePrompt } = await import("@/lib/learning/rules");
    const r = await actOnRulePrompt(db, ctx, { lessonId: p.id, choice, idempotencyId: idem("rule.prompt.act") });
    setError(r.ok ? null : r.message);
    await onChanged();
  };
  return (
    <section className="card" aria-labelledby="suggestions-h">
      <h2 id="suggestions-h">Suggestions</h2>
      {error ? <p role="alert" className="field-error wrap">{error}</p> : null}
      <ul className="plain-list">
        {view.prompts.map((p) => (
          <SuggestionItem
            key={p.id}
            prompt={p}
            choices={view.choices[p.id] ?? ["Got it"]}
            chosen={view.chosen[p.id] ?? null}
            canAct={ctx.role === "owner"}
            onAct={(c) => void act(p, c)}
          />
        ))}
      </ul>
    </section>
  );
}

function SuggestionItem({
  prompt,
  choices,
  chosen,
  canAct,
  onAct,
}: {
  prompt: LessonView;
  choices: string[];
  chosen: string | null;
  canAct: boolean;
  onAct: (choice: string) => void;
}) {
  return (
    <li className="wrap">
      <p className="wrap">{prompt.sentence}</p>
      <p className="muted">Threshold: {prompt.ourEstimate ? "our estimate" : "your setting"}</p>
      {prompt.status === "acted" ? (
        <p aria-live="polite">{chosen ? `Noted: you chose ${chosen}.` : "Noted."}</p>
      ) : canAct ? (
        <div className="chip">
          {choices.map((c) => (
            <Button key={c} contract="RULE.prompt.act" onClick={() => onAct(c)}>
              {c}
            </Button>
          ))}
        </div>
      ) : null}
    </li>
  );
}

export function LessonsList({ view }: { view: LessonsView }) {
  return (
    <div data-contract="LESSONS.tab">
      {view.lessons.length ? (
        <ul className="plain-list" aria-label="Lessons">
          {view.lessons.map((l) => (
            <LessonItem key={l.id} lesson={l} />
          ))}
        </ul>
      ) : (
        <p className="wrap">Lessons appear after your first replies</p>
      )}
    </div>
  );
}
