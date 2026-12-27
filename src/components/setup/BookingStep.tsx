"use client";

/**
 * Setup step 9 (BP-16, SCREENS_SPEC §2): the booking link. Same rule as Settings → Booking:
 * an https address, saved through the action wrapper; "Open my link" lets the founder check it.
 */
import { useState } from "react";
import { Button } from "../ds/Button";

export function BookingStep({ current, onSave, onSkip, onDone }: { current: string | null; onSave: (url: string) => Promise<string | null>; onSkip: () => void; onDone: () => void }) {
  const [value, setValue] = useState(current ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const submit = async () => {
    const msg = await onSave(value);
    setError(msg);
    if (msg === null) setSaved(value.trim());
  };
  return (
    <section aria-labelledby="step-booking-h">
      <h2 id="step-booking-h" tabIndex={-1}>
        Your booking link
      </h2>
      <p className="wrap">
        Paste your Cal.com or Calendly link. When a prospect asks to meet, the reply we draft includes it. Your booking
        tool sends the invitation and reminders.
      </p>
      <div className="field">
        <label htmlFor="setup-booking-link">Booking link</label>
        <input
          id="setup-booking-link"
          type="url"
          inputMode="url"
          autoComplete="off"
          placeholder="https://cal.com/your-name/30min"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "setup-booking-link-error" : undefined}
        />
      </div>
      {error ? (
        <p id="setup-booking-link-error" className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      {saved ? (
        <>
          <p className="wrap">Saved — open it once to check it works</p>
          <p className="wrap">
            <a href={saved} target="_blank" rel="noopener noreferrer" data-contract="BOOK.link.open">
              Open my link
            </a>
          </p>
        </>
      ) : null}
      <div className="action-row">
        {saved ? (
          <Button contract="BOOK.link.done" primary onClick={onDone}>
            Finish setup
          </Button>
        ) : (
          <Button contract="BOOK.link.save" primary onClick={() => void submit()}>
            Save link
          </Button>
        )}
        <Button contract="BOOK.link.skip" onClick={onSkip}>
          Skip for now
        </Button>
      </div>
    </section>
  );
}
