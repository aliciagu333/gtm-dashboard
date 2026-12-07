"use client";

/**
 * One account's 10 criteria with the founder's override (BP-05a, CRIT.override, F-S2-16). Each
 * row shows its state; "Override" opens a small form: the new state and a note saying why. An
 * empty note is refused (the note is the audit trail). An overridden row says "Overridden by".
 * Lives in the gallery as a fixture until BP-06's account page uses it.
 */
import { useRef, useState } from "react";
import type { CriterionState } from "@/lib/research/schemas";
import { Button } from "../ds/Button";
import { FieldError } from "../ds/FieldError";

export interface CriterionItem {
  position: number;
  label: string;
  required: boolean;
  state: CriterionState;
  overridden: boolean;
  note: string | null;
}

const STATE_WORDS: Record<CriterionState, string> = { met: "Met", not_met: "Not met", unknown: "Unknown" };
const NOTE_MESSAGE = "Write a short note saying why.";

function OverrideForm({
  item,
  onSave,
  onCancel,
}: {
  item: CriterionItem;
  onSave: (state: CriterionState, note: string) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [state, setState] = useState<CriterionState>(item.state);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const id = `override-${item.position}`;
  const save = async () => {
    if (note.trim() === "") {
      setError(NOTE_MESSAGE);
      noteRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const message = await onSave(state, note);
      setError(message);
      if (message) noteRef.current?.focus();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card">
      <fieldset className="choice-group">
        <legend>New state for criterion {item.position}</legend>
        {(["met", "not_met", "unknown"] as const).map((s) => (
          <div key={s} className="choice">
            <input type="radio" id={`${id}-${s}`} name={`${id}-state`} value={s} checked={state === s} onChange={() => setState(s)} />
            <label htmlFor={`${id}-${s}`} className="choice-text">
              {STATE_WORDS[s]}
            </label>
          </div>
        ))}
      </fieldset>
      <div className="field">
        <label htmlFor={`${id}-note`}>Note</label>
        <textarea
          ref={noteRef}
          id={`${id}-note`}
          className="text-area"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-note-error` : undefined}
        />
        {error ? <FieldError fieldId={`${id}-note`} message={error} /> : null}
      </div>
      <div className="action-row">
        <Button contract="CRIT.override" primary onClick={save} disabled={busy}>
          Save
        </Button>
        <Button contract="CRIT.override" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function CriteriaPanel({
  title,
  fit,
  items,
  by,
  onSave,
}: {
  title: string;
  fit: string;
  items: CriterionItem[];
  by: string;
  onSave: (position: number, state: CriterionState, note: string) => Promise<string | null>;
}) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <section aria-labelledby="criteria-h">
      <h3 id="criteria-h">{title}</h3>
      <p className="wrap">{fit}</p>
      <ul className="criteria-list">
        {items.map((c) => (
          <li key={c.position} className="card">
            <p className="wrap">
              Criterion {c.position}: {c.label}
              {c.required ? <span className="muted"> (required)</span> : null}
            </p>
            <p className="wrap">State: {STATE_WORDS[c.state]}</p>
            {c.overridden ? (
              <p className="wrap muted">
                Overridden by {by}: {c.note}
              </p>
            ) : null}
            {open === c.position ? (
              <OverrideForm
                item={c}
                onCancel={() => setOpen(null)}
                onSave={async (state, note) => {
                  const message = await onSave(c.position, state, note);
                  if (!message) setOpen(null);
                  return message;
                }}
              />
            ) : (
              <div className="action-row">
                <Button contract="CRIT.override" onClick={() => setOpen(c.position)} ariaLabel={`Override criterion ${c.position}`}>
                  Override
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
