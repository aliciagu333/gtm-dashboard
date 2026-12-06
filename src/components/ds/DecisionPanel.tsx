/**
 * The Decision panel (F-X-13, UI-34). A judged card: a plain-language Decision sentence, the
 * person, the Evidence that supports it, and an action row. The card root is NOT a button and
 * holds no nested interactive elements — the actions sit in a separate row.
 */
import { Button } from "./Button";
import { PlainText } from "@/lib/ui/plain-text";

export interface DecisionAction {
  contract: string;
  label: string;
  primary?: boolean;
}

export function DecisionPanel({
  headline,
  person,
  stats,
  actions,
  voiceNote,
}: {
  headline: string;
  person: { initials: string; name: string; role: string };
  stats: { emails: number; linkedin: number; overDays: number };
  actions: DecisionAction[];
  voiceNote?: string;
}) {
  return (
    <article className="decision card" aria-label={`Decision for ${person.name}`}>
      <header className="decision-head">
        <span className="avatar num" aria-hidden="true">
          {person.initials}
        </span>
        <span className="decision-person wrap">
          <PlainText>{person.name}</PlainText>
          <span className="label decision-role">{person.role}</span>
        </span>
      </header>

      <p className="section-label">Decision</p>
      <p className="decision-sentence">{headline}</p>

      <p className="section-label">Evidence</p>
      <ul className="decision-stats num">
        <li>{stats.emails} emails</li>
        <li>{stats.linkedin} LinkedIn</li>
        <li>{stats.overDays} days in queue</li>
      </ul>

      {voiceNote ? (
        <p className="decision-note wrap">
          <PlainText>{voiceNote}</PlainText>
        </p>
      ) : null}

      <div className="action-row">
        {actions.map((a) => (
          <Button key={a.contract} contract={a.contract} primary={a.primary} pendingUntilHydrated={a.primary}>
            {a.label}
          </Button>
        ))}
      </div>
    </article>
  );
}
