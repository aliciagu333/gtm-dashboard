"use client";

/**
 * Settings -> an open agent question (BP-03a, contract ASK.answer). When an agent is unsure it
 * asks the founder a short question with a few choices. Answering it here closes the question
 * and saves the choice. If it is never answered, its safe default applies — and the safe
 * default is never a send (enforced in src/lib/jobs/questions.ts).
 */
import { Button } from "./Button";

export interface AgentQuestionProps {
  question: { id: string; question: string; options: { id: string; label: string }[] };
  status: string | null;
  onAnswer: (choice: string) => void;
  /** Today's asks (BP-08) use TODAY.ask.answer; Settings keeps ASK.answer. */
  contract?: string;
}

export function AgentQuestion(props: AgentQuestionProps) {
  return (
    <section aria-labelledby="ask-h">
      <h2 id="ask-h">A quick question from your agents</h2>
      <p className="wrap">{props.question.question}</p>
      <div className="stack">
        {props.question.options.map((o) => (
          <Button key={o.id} contract={props.contract ?? "ASK.answer"} onClick={() => props.onAnswer(o.id)}>
            {o.label}
          </Button>
        ))}
      </div>
      {props.status ? <p role="status">{props.status}</p> : null}
    </section>
  );
}
