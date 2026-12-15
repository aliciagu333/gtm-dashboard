"use client";

/**
 * Coaching note in a meeting kit (BP-32 step 6, F-S8-12, contract COACH.note). Written by the Owner;
 * shared only with the first sales hire (opRecipients). BP-17's meeting kit mounts it.
 */
import { useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { saveCoachingNote } from "@/lib/shared/team";
import { Button } from "../ds/Button";

export function CoachNote({ db, ctx, meetingId }: { db: Db; ctx: ActionContext; meetingId: string | null }) {
  const [text, setText] = useState("");
  const [saved, setSaved] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const onSave = async () => {
    const r = await saveCoachingNote(db, ctx, { meetingId, note: text });
    if (!r.ok) setError(r.message);
    else {
      setError(null);
      setSaved((s) => [...s, text.trim()]);
      setText("");
    }
  };
  const id = `coach-note-${meetingId ?? "kit"}`;
  return (
    <div className="field" data-contract="COACH.note">
      <label htmlFor={id}>Coaching note (only your first sales hire sees it)</label>
      <textarea id={id} value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} />
      <Button contract="CMP.coach.save" onClick={() => void onSave()}>
        Save
      </Button>
      {error ? <p className="field-error wrap">{error}</p> : null}
      <ul>
        {saved.map((n, i) => (
          <li key={i} className="wrap">
            {n}
          </li>
        ))}
      </ul>
    </div>
  );
}
