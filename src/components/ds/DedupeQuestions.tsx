"use client";

/**
 * Settings -> the agents' "Same company?" / "Same person?" questions (BP-05a, DEDUPE.answer,
 * F-S2-13, AI-42). Look-alike records are never merged on their own: the founder answers Yes
 * (merge) or No (keep apart). An unanswered question expires to the safe default, keep apart.
 * The question text names records the founder or the agents added; it is shown as plain text.
 */
import { Button } from "./Button";

export interface DedupeQuestion {
  id: string;
  question: string;
  kind: "company" | "person";
}

export function DedupeQuestions({
  questions,
  status,
  onAnswer,
}: {
  questions: DedupeQuestion[];
  status: string | null;
  onAnswer: (id: string, same: boolean) => void;
}) {
  if (questions.length === 0 && !status) return null;
  return (
    <section aria-labelledby="dedupe-h">
      <h2 id="dedupe-h">Look-alike records</h2>
      {questions.length ? (
        <ul className="plain-list">
          {questions.map((q) => (
            <li key={q.id}>
              <p className="wrap">{q.question}</p>
              <div className="action-row">
                <Button contract="DEDUPE.answer" onClick={() => onAnswer(q.id, true)}>
                  {q.kind === "person" ? "Yes, one person" : "Yes, one company"}
                </Button>
                <Button contract="DEDUPE.answer" onClick={() => onAnswer(q.id, false)}>
                  No, keep apart
                </Button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  );
}
