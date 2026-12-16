"use client";

/** BP-14 Settings → LinkedIn: the daily limit for assisted pastes (0–30, default 15; LI.cap.set). */
import { useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import { Button } from "@/components/ds/Button";
import { FieldError } from "@/components/ds/FieldError";
import { linkedinSettings } from "@/lib/linkedin/list";
import { setLinkedInDailyCap } from "@/lib/linkedin/actions";
import { MAX_DAILY_CAP } from "@/lib/linkedin/assist";

export function LinkedInSettings({ db, ws }: { db: Db; ws: string }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  useEffect(() => {
    void linkedinSettings(db, ws).then((s) => setValue(String(s.cap)));
  }, [db, ws]);

  const onSave = async () => {
    setSaved(null);
    const n = value.trim() === "" ? Number.NaN : Number(value);
    const r = await setLinkedInDailyCap(db, { role: "owner", ws, actorId: null }, { cap: n, idempotencyId: `li-cap-${crypto.randomUUID()}` });
    if (!r.ok) {
      setError(`Choose a whole number between 0 and ${MAX_DAILY_CAP}.`);
      return;
    }
    setError(null);
    setSaved(`Saved: up to ${n} assisted pastes a day.`);
  };

  return (
    <section aria-labelledby="li-settings-h" id="linkedin">
      <h2 id="li-settings-h">LinkedIn</h2>
      <p className="wrap">You always press Send on LinkedIn yourself. Copy and open always works; the limit is for the optional paste helper.</p>
      <label htmlFor="li-cap">LinkedIn daily limit (0–{MAX_DAILY_CAP})</label>
      <input
        id="li-cap"
        inputMode="numeric"
        value={value}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "li-cap-error" : undefined}
        onChange={(e) => setValue(e.target.value)}
      />
      {error ? <FieldError fieldId="li-cap" message={error} /> : null}
      <Button contract="LI.cap.set" onClick={() => void onSave()}>
        Save limit
      </Button>
      {saved ? <p className="wrap">{saved}</p> : null}
    </section>
  );
}
