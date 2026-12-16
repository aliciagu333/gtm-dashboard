"use client";

/**
 * Settings -> Notifications -> Alerts (BP-29, NOTIF.toggle, F-S9-04, D621). One switch per alert
 * type: on = right away, off = in the daily digest. Safety alerts are always on and say why.
 * "Pause real-time, keep digest" moves the rest into the digest and ends by itself.
 */
import { useState } from "react";
import { SAFETY_TYPES, NOTIF_TYPES, type NotifType, type TypePrefs } from "@/lib/notify/prefs";

export const NOTIF_LABELS: Record<NotifType, string> = {
  positive_reply: "Positive replies",
  meeting_booked: "Meeting booked",
  meeting_changed: "Meeting moved or cancelled",
  meeting_soon: "Meeting in 2 hours",
  opt_out: "Opt-outs",
  send_failure: "Emails that didn't send",
  bounce_spike: "Bounce warnings",
  safety_pause: "Sending paused by a safety check",
  research_finished: "Research finished",
  approval_done: "Approvals done",
  weekly_lessons: "Weekly lessons",
  followed_signal: "New signal on a followed account",
};

const isSafety = (t: string) => (SAFETY_TYPES as readonly string[]).includes(t);

export function NotificationTogglesPanel({
  prefs,
  pauseLabel,
  onSave,
}: {
  prefs: TypePrefs;
  /** The pause end, in the founder's local time ("Fri, Dec 11 at 5:00 PM"), or null. */
  pauseLabel: (ms: number) => string;
  onSave: (input: { types?: Partial<Record<NotifType, boolean>>; pauseRealtime?: boolean }) => Promise<{ ok: true; prefs: TypePrefs } | { ok: false; message: string }>;
}) {
  const [current, setCurrent] = useState(prefs);
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (input: Parameters<typeof onSave>[0]) => {
    setBusy(true);
    setStatus("Saving…");
    const r = await onSave(input);
    setBusy(false);
    if (r.ok) {
      setCurrent(r.prefs);
      setStatus("Saved.");
    } else setStatus(r.message);
  };

  const paused = current.pauseRealtimeUntilMs;
  return (
    <div data-contract="NOTIF.toggle" className="stack">
      <h3>Right away or in the digest</h3>
      <p className="wrap">Turn an alert off to get it in the daily digest instead.</p>
      <ul className="stack">
        {NOTIF_TYPES.map((t) => {
          const on = current.types[t];
          const safety = isSafety(t);
          const labelId = `notif-${t}`;
          return (
            <li key={t} className="row">
              <button
                type="button"
                role="switch"
                className="notif-switch"
                aria-checked={on}
                aria-labelledby={labelId}
                aria-describedby={safety ? "notif-safety-note" : undefined}
                disabled={busy || safety}
                onClick={() => void save({ types: { [t]: !on } })}
              >
                <span aria-hidden="true">{on ? "On" : "Off"}</span>
              </button>
              <span id={labelId}>{NOTIF_LABELS[t]}</span>
            </li>
          );
        })}
      </ul>
      <p id="notif-safety-note" className="wrap">
        Safety alerts (opt-outs, emails that didn&rsquo;t send, bounce warnings and safety pauses) are always on and can&rsquo;t be turned off.
      </p>
      {paused !== null ? (
        <>
          <p className="wrap">Real-time alerts paused until {pauseLabel(paused)}. Safety alerts still arrive right away.</p>
          <button type="button" className="btn" disabled={busy} onClick={() => void save({ pauseRealtime: false })}>
            Resume real-time
          </button>
        </>
      ) : (
        <button type="button" className="btn" disabled={busy} onClick={() => void save({ pauseRealtime: true })}>
          Pause real-time, keep digest
        </button>
      )}
      {status ? <p role="status">{status}</p> : null}
    </div>
  );
}
