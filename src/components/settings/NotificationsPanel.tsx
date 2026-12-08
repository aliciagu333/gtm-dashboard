"use client";

/**
 * Settings -> Notifications (BP-23, F-S9-04, NOTIF.digest.time). One daily digest of counts at the
 * founder's chosen local time, in the browser's time zone, optionally emailed to their own
 * address. Real-time alerts (six kinds) always show in the app; there is no all-off switch.
 */
import { useId, useState } from "react";
import { FieldError } from "../ds/FieldError";

export interface NotifPrefsView {
  digestTime: string;
  tz: string;
  alsoEmailMe: boolean;
  /** The next digest, already written in the founder's local time, e.g. "Tomorrow at 7:15 AM". */
  nextLabel: string;
}

export function NotificationsPanel({
  prefs,
  onSave,
}: {
  prefs: NotifPrefsView;
  onSave: (p: { digestTime: string; alsoEmailMe: boolean }) => Promise<{ ok: boolean; message: string; nextLabel?: string }>;
}) {
  const [time, setTime] = useState(prefs.digestTime);
  const [email, setEmail] = useState(prefs.alsoEmailMe);
  const [next, setNext] = useState(prefs.nextLabel);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const timeId = useId();
  const emailId = useId();
  const errorId = `${timeId}-error`;

  const save = async () => {
    setBusy(true);
    setError(null);
    setStatus("Saving…");
    const r = await onSave({ digestTime: time, alsoEmailMe: email });
    setBusy(false);
    if (r.ok) {
      setStatus(r.message);
      if (r.nextLabel) setNext(r.nextLabel);
    } else {
      setStatus(null);
      setError(r.message);
    }
  };

  return (
    <section aria-labelledby="notif-h" id="notifications">
      <h2 id="notif-h">Notifications</h2>
      <div data-contract="NOTIF.digest.time" className="stack">
        <p className="wrap">
          You get one daily digest with counts, never message text. Positive replies, meetings booked or changed, meetings in
          2 hours, opt-outs, emails that didn&rsquo;t send and bounce warnings show right away.
        </p>
        <label htmlFor={timeId}>Daily digest time</label>
        <input
          id={timeId}
          type="time"
          value={time}
          disabled={busy}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          onChange={(e) => setTime(e.target.value)}
        />
        <p className="wrap">Time zone: {prefs.tz} (from this browser)</p>
        <label htmlFor={emailId} className="row">
          <input id={emailId} type="checkbox" checked={email} disabled={busy} onChange={(e) => setEmail(e.target.checked)} />
          Also email it to me
        </label>
        <button type="button" className="btn" onClick={save} disabled={busy}>
          Save
        </button>
        {error ? <FieldError fieldId={timeId} message={error} /> : null}
        {status ? <p role="status">{status}</p> : null}
        <p>Next digest: {next}</p>
      </div>
      <h3>When the app is closed</h3>
      <p className="wrap">
        Nothing runs while this tab is closed. Replies still arrive in Gmail with the Reply watcher&rsquo;s labels, and your
        booking tool sends its own meeting reminders. The digest shows the next time you open the app.
      </p>
    </section>
  );
}
