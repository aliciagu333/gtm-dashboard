"use client";

/**
 * BP-16 screens: Settings → Booking (link, test booking, capture health), Today's "Meetings to
 * check" (invitation suggestions and unmatched meetings), and the "Booked" button on an account.
 * Each change goes through src/lib/booking/actions.ts (the action wrapper); the app never emails
 * the prospect: their booking tool does.
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { Button } from "../ds/Button";
import type { BookingSettingsView, MeetingsToCheck, AccountMeetingLine } from "@/lib/app/booking-view";

type Clock = () => number;

// ---------- Settings → Booking (and the setup step) ----------

export function BookingLinkForm({ db, ctx, initialUrl, onSaved }: { db: Db; ctx: ActionContext; initialUrl: string | null; onSaved?: (url: string) => void }) {
  const [value, setValue] = useState(initialUrl ?? "");
  const [saved, setSaved] = useState<string | null>(initialUrl);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const onSave = async () => {
    const { saveBookingLink } = await import("@/lib/booking/actions");
    const r = await saveBookingLink(db, ctx, { url: value });
    if (!r.ok) {
      setError(r.message);
      setMessage(null);
      return;
    }
    setError(null);
    setSaved(r.data?.url ?? value.trim());
    setMessage(r.data?.message ?? null);
    onSaved?.(r.data?.url ?? value.trim());
  };
  return (
    <>
      <label htmlFor="booking-link-input">Booking link (Cal.com or Calendly)</label>
      <input
        id="booking-link-input"
        type="url"
        inputMode="url"
        autoComplete="off"
        placeholder="https://cal.com/your-name/30min"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "booking-link-input-error" : "booking-link-help"}
      />
      {error ? (
        <p id="booking-link-input-error" className="field-error" role="alert">
          {error}
        </p>
      ) : null}
      <p id="booking-link-help" className="wrap">
        We add this link, with a tag for each person, when a prospect asks to meet. Your booking tool sends the
        invitation and reminders; this app never emails them about the meeting.
      </p>
      <div className="stack">
        <Button contract="BOOK.link.save" primary onClick={() => void onSave()}>
          Save link
        </Button>
      </div>
      {message ? <p className="wrap">{message}</p> : null}
      {saved ? (
        <p className="wrap">
          <a href={saved} target="_blank" rel="noopener noreferrer" data-contract="BOOK.link.open">
            Open my link
          </a>
        </p>
      ) : null}
    </>
  );
}

export function BookingPanel({
  db,
  ctx,
  view,
  nowMs,
  founderZone,
  checkNow,
  onChanged,
}: {
  db: Db;
  ctx: ActionContext;
  view: BookingSettingsView;
  nowMs: Clock;
  founderZone: string;
  /** Runs one Gmail check now (the same check that finds replies). */
  checkNow?: () => Promise<void>;
  onChanged: () => void;
}) {
  const [testStart, setTestStart] = useState<number | null>(null);
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [fix, setFix] = useState<Readonly<Record<string, readonly string[]>> | null>(null);
  const [showFix, setShowFix] = useState(false);

  const poll = useCallback(async () => {
    if (testStart === null) return;
    const { testBookingStatus } = await import("@/lib/booking/actions");
    if (checkNow) await checkNow().catch(() => undefined);
    const st = await testBookingStatus(db, ctx.ws, { startedAtMs: testStart, nowMs: nowMs(), founderZone });
    setTestMsg(st.message);
    if (st.state !== "waiting") {
      setFix(st.fixSteps);
      setTestStart(null);
      onChanged();
    }
  }, [testStart, db, ctx.ws, nowMs, founderZone, checkNow, onChanged]);

  useEffect(() => {
    if (testStart === null) return;
    const t = setInterval(() => void poll().catch(() => undefined), 3000);
    return () => clearInterval(t);
  }, [testStart, poll]);

  const onTest = async () => {
    const { startBookingTest } = await import("@/lib/booking/actions");
    const r = await startBookingTest(db, ctx, { nowMs: nowMs() });
    if (!r.ok) {
      setTestMsg(r.message);
      return;
    }
    setFix(null);
    setTestStart(r.data?.startedAtMs ?? nowMs());
    setTestMsg("Waiting for the booking email (up to 10 minutes)…");
  };

  const toolKey = view.tool === "calendly" || view.tool === "cal_com" ? view.tool : "other";
  return (
    <section aria-labelledby="booking-h" id="booking">
      <h2 id="booking-h">Booking</h2>
      <BookingLinkForm db={db} ctx={ctx} initialUrl={view.url} onSaved={onChanged} />

      <h3>Check that bookings reach this app</h3>
      <p className="wrap">
        Book your own link with a test address (for example your-name+test@gmail.com). We look for the booking
        tool&rsquo;s email in your Gmail and show the time we read from it. No meeting is kept.
      </p>
      <div className="stack">
        <Button contract="BOOK.capture.test" onClick={() => void onTest()} disabled={!view.url || !view.gmailConnected || testStart !== null}>
          Make a test booking
        </Button>
      </div>
      {!view.gmailConnected ? <p className="wrap muted">Connect Gmail in Sending first.</p> : null}
      {view.url ? null : <p className="wrap muted">Save your booking link first.</p>}
      {testMsg ? <p className="wrap">{testMsg}</p> : null}
      {fix ? (
        <ol className="wrap">
          {fix[toolKey].map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
      ) : null}

      <h3>Booking emails</h3>
      <p className="wrap">
        {view.lastRecognised ? `Last booking email recognised: ${view.lastRecognised}` : "No booking email recognised yet."}
      </p>
      {view.health.unknownFormats > 0 ? (
        <p className="wrap">
          {view.health.unknownFormats === 1
            ? "1 booking email was in a layout we couldn't read. No meeting was guessed from it; press \"Booked\" on the account if it was a real booking."
            : `${view.health.unknownFormats} booking emails were in a layout we couldn't read. No meeting was guessed from them; press "Booked" on the account if they were real bookings.`}
        </p>
      ) : null}
      {view.health.warning ? (
        <>
          <p className="wrap notice">{view.health.warning}</p>
          <div className="stack">
            <Button contract="BOOK.health.fix" ariaExpanded={showFix} ariaControls="booking-fix-steps" onClick={() => setShowFix((v) => !v)}>
              How to fix this
            </Button>
          </div>
          {showFix ? (
            <BookingFixSteps id="booking-fix-steps" tool={toolKey} />
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function BookingFixSteps({ id, tool }: { id: string; tool: "calendly" | "cal_com" | "other" }) {
  const [steps, setSteps] = useState<readonly string[]>([]);
  useEffect(() => {
    void import("@/lib/booking/actions").then((m) => setSteps(m.BOOKING_FIX_STEPS[tool]));
  }, [tool]);
  return (
    <ol id={id} className="wrap" aria-label="Turn on booking emails">
      {steps.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ol>
  );
}

// ---------- Today: meetings to check ----------

export function MeetingsToCheckPanel({ db, ctx, data, onChanged }: { db: Db; ctx: ActionContext; data: MeetingsToCheck; onChanged: () => void }) {
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  if (!data.suggestions.length && !data.unmatched.length) return null;

  const decide = async (id: string, accept: boolean) => {
    const { acceptSuggestion } = await import("@/lib/booking/actions");
    const r = await acceptSuggestion(db, ctx, { suggestionId: id, accept });
    if (!r.ok) setError(r.message);
    else {
      setError(null);
      onChanged();
    }
  };
  const link = async (meetingId: string) => {
    const accountId = picked[meetingId];
    if (!accountId) {
      setError("Pick the account this meeting is with.");
      return;
    }
    const { linkUnmatched } = await import("@/lib/booking/actions");
    const r = await linkUnmatched(db, ctx, { meetingId, accountId });
    if (!r.ok) setError(r.message);
    else {
      setError(null);
      onChanged();
    }
  };

  return (
    <section aria-labelledby="meetings-check-h">
      <h2 id="meetings-check-h">Meetings to check</h2>
      {data.suggestions.map((s) => (
        <div key={s.id} className="card" data-contract="BOOK.suggest.accept">
          <p className="wrap">{s.text}</p>
          <p className="wrap muted">{s.when}</p>
          <div className="stack">
            <Button contract="BOOK.suggest.accept" primary onClick={() => void decide(s.id, true)}>
              Add it
            </Button>
            <Button contract="BOOK.suggest.accept" onClick={() => void decide(s.id, false)}>
              Not a meeting
            </Button>
          </div>
        </div>
      ))}
      {data.unmatched.map((m) => (
        <div key={m.id} className="card" data-contract="BOOK.unmatched.link">
          <p className="wrap">
            Someone booked a meeting{m.invitee ? ` (${m.invitee})` : ""} that we couldn&rsquo;t match to an account.
          </p>
          <p className="wrap muted">{m.when}</p>
          <div className="field">
            <label htmlFor={`unmatched-${m.id}`}>Which account?</label>
            <select id={`unmatched-${m.id}`} value={picked[m.id] ?? ""} onChange={(e) => setPicked((p) => ({ ...p, [m.id]: e.target.value }))}>
              <option value="">Choose an account</option>
              {data.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.domain})
                </option>
              ))}
            </select>
          </div>
          <div className="stack">
            <Button contract="BOOK.unmatched.link" primary onClick={() => void link(m.id)}>
              Link
            </Button>
          </div>
        </div>
      ))}
      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

// ---------- Account: the Booked button ----------

const ZONES = [
  "America/Los_Angeles",
  "America/Denver",
  "America/Chicago",
  "America/New_York",
  "America/Toronto",
  "America/Sao_Paulo",
  "Europe/London",
  "Europe/Dublin",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Amsterdam",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "UTC",
];

export function BookedButton({
  db,
  ctx,
  accountId,
  founderZone,
  nowMs,
  meetings,
  onChanged,
}: {
  db: Db;
  ctx: ActionContext;
  accountId: string;
  founderZone: string;
  nowMs: Clock;
  meetings: AccountMeetingLine[];
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [zone, setZone] = useState(founderZone);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const zones = ZONES.includes(founderZone) ? ZONES : [founderZone, ...ZONES];

  const onSave = async () => {
    const { markBooked } = await import("@/lib/booking/actions");
    const r = await markBooked(db, ctx, { accountId, local: `${date}T${time}`, zone, nowMs: nowMs() });
    if (!r.ok) {
      setError(r.message);
      return;
    }
    setError(null);
    setOpen(false);
    setMessage("Meeting saved. Follow-ups to this account are stopped.");
    onChanged();
  };

  return (
    <section aria-labelledby="account-meetings-h">
      <h2 id="account-meetings-h">Meetings</h2>
      {meetings.length ? (
        <ul className="wrap">
          {meetings.map((m) => (
            <li key={m.id}>
              {m.founderTime}
              {m.attendeeTime ? ` (${m.attendeeTime})` : ""}
              {m.status === "rescheduled" ? " · moved" : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="wrap muted">No meeting yet.</p>
      )}
      <div className="stack">
        <Button contract="BOOK.booked" ariaExpanded={open} ariaControls="booked-form" onClick={() => setOpen((v) => !v)}>
          Booked
        </Button>
      </div>
      {open ? (
        <div id="booked-form" className="card">
          <p className="wrap">Agreed a meeting outside your booking tool? Add it here; this account&rsquo;s follow-ups stop.</p>
          <div className="field">
            <label htmlFor="booked-date">Date</label>
            <input id="booked-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="booked-time">Time</label>
            <input id="booked-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="booked-zone">Zone</label>
            <select id="booked-zone" value={zone} onChange={(e) => setZone(e.target.value)}>
              {zones.map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="stack">
            <Button contract="BOOK.booked" primary onClick={() => void onSave()}>
              Save meeting
            </Button>
          </div>
        </div>
      ) : null}
      {message ? <p className="wrap">{message}</p> : null}
    </section>
  );
}
