"use client";

/**
 * Settings -> Sending (BP-03e). Connect Gmail (send + read only), reply capture health in
 * words, the send session ("Start sending" / "Keep sending"), one "Couldn't confirm this sent"
 * card per send Gmail could not confirm, and the optional Reply watcher guide. Contracts:
 * GMAIL.connect, CAPTURE.view, SEND.session.start, SEND.unknown.decide, WATCHER.setup.
 * Presentational only: the Settings page owns the controller and the database.
 */
import { Button } from "./Button";
import type { SendingState } from "@/lib/app/sending";
import { REPLY_WATCHER_SCRIPT, WATCHER_GUIDE_STEPS } from "@/lib/mail/watcher";
import { GMAIL_CONNECT_MESSAGES } from "@/lib/mail/consent";

export interface SendingPanelProps {
  state: SendingState | null;
  zone: string;
  connectError: string | null;
  /** Google said a Workspace admin blocks this app: show the steps for the admin. */
  adminBlocked: boolean;
  sessionError: string | null;
  showDetails: boolean;
  watcherResult: string | null;
  busy: boolean;
  onConnect: () => void;
  onDetails: () => void;
  onSession: () => void;
  onDecide: (sendId: string, choice: "sent" | "send_again") => void;
  onCheckWatcher: () => void;
}

/** What a Google Workspace admin does to allow the app (admin.google.com). */
const ADMIN_STEPS = [
  "Open admin.google.com and sign in as an admin.",
  "Go to Security, then Access and data control, then API controls.",
  "Under App access control, choose Manage third-party app access, find this app and set it to Trusted.",
  "Come back here and press Connect Gmail again.",
];

function ConnectError({ message, admin }: { message: string | null; admin: boolean }) {
  if (!message) return null;
  return (
    <>
      <p role="alert" className="wrap">
        {message}
      </p>
      {admin ? (
        <ol className="wrap" aria-label="Steps for your Google Workspace admin">
          {ADMIN_STEPS.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      ) : null}
    </>
  );
}

function timeOf(ms: number, zone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(ms);
}

export function SendingPanel(p: SendingPanelProps) {
  const s = p.state;
  const connected = !!s?.mailbox;
  return (
    <section aria-labelledby="sending-h">
      <h2 id="sending-h">Sending</h2>
      {s?.operatorMessage && s.operatorMessage !== p.sessionError ? (
        <p role="status" className="wrap">
          {s.operatorMessage}
        </p>
      ) : null}
      {!connected ? (
        <>
          <p className="wrap">{GMAIL_CONNECT_MESSAGES.why}</p>
          <div className="stack">
            <Button contract="GMAIL.connect" primary onClick={p.onConnect} disabled={p.busy || !s}>
              Connect Gmail
            </Button>
          </div>
          <ConnectError message={p.connectError} admin={p.adminBlocked} />
        </>
      ) : (
        <>
          <p className="wrap">Gmail connected: {s.mailbox!.address}</p>
          <p className="wrap" role="status">
            Replies: {s.capture.words}
          </p>
          {s.capture.state !== "healthy" && s.capture.fix ? <p className="wrap">{s.capture.fix}</p> : null}
          {s.mailbox!.pausedReason ? (
            <>
              <div className="stack">
                <Button contract="GMAIL.connect" primary onClick={p.onConnect} disabled={p.busy}>
                  Reconnect Gmail
                </Button>
              </div>
              <ConnectError message={p.connectError} admin={p.adminBlocked} />
            </>
          ) : s.needsGoogle ? (
            <p className="wrap">Press Start sending to let this tab use Gmail again. Google asks once an hour.</p>
          ) : null}
          {s.watcher.state === "silent" ? <p className="wrap">{s.watcher.words}</p> : null}
          <div className="stack">
            <Button contract="CAPTURE.view" onClick={p.onDetails} ariaExpanded={p.showDetails} ariaControls="capture-details">
              Reply check details
            </Button>
          </div>
          {p.showDetails ? (
            <dl id="capture-details">
              <dt>Last check</dt>
              <dd>{s.capture.lastCheckOkAtMs !== null ? timeOf(s.capture.lastCheckOkAtMs, p.zone) : "Not yet"}</dd>
              <dt>Reply watcher last ran</dt>
              <dd>{s.watcher.lastRunMs !== null ? timeOf(s.watcher.lastRunMs, p.zone) : "Not set up"}</dd>
              <dt>Health</dt>
              <dd>{s.capture.reason ?? s.capture.words}</dd>
            </dl>
          ) : null}

          <div className="stack">
            <Button
              contract="SEND.session.start"
              primary={!s.mailbox!.pausedReason}
              onClick={p.onSession}
              disabled={p.busy || !!s.mailbox!.pausedReason}
            >
              {s.sessionAction === "keep" || (s.session && s.sessionAction === null) ? "Keep sending" : "Start sending"}
            </Button>
            {s.mailbox!.pausedReason ? <p className="wrap">Reconnect Gmail first, then you can start sending.</p> : null}
          </div>
          {s.session ? <p className="wrap">Sending until {timeOf(s.session.untilMs, p.zone)}</p> : null}
          {p.sessionError ? (
            <p role="alert" className="wrap">
              {p.sessionError}
            </p>
          ) : null}

          {s.unconfirmed.map((u) => (
            <section key={u.id} className="card" aria-labelledby={`unconfirmed-${u.id}`}>
              <h3 id={`unconfirmed-${u.id}`}>Couldn&rsquo;t confirm this sent</h3>
              <p className="wrap">
                Gmail didn&rsquo;t confirm the email to {u.recipient}, and it isn&rsquo;t in your Sent folder. Check Gmail, then tell us.
              </p>
              <div className="stack">
                <Button contract="SEND.unknown.decide" onClick={() => p.onDecide(u.id, "sent")} disabled={p.busy}>
                  It was sent
                </Button>
                <Button contract="SEND.unknown.decide" onClick={() => p.onDecide(u.id, "send_again")} disabled={p.busy}>
                  Send again
                </Button>
              </div>
            </section>
          ))}

          <details>
            <summary>Set up Reply watcher</summary>
            <ol className="wrap">
              {WATCHER_GUIDE_STEPS.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
            <label htmlFor="watcher-script">Reply watcher script for Google Apps Script</label>
            <textarea id="watcher-script" readOnly rows={8} value={REPLY_WATCHER_SCRIPT} />
            <div className="stack">
              <Button contract="WATCHER.setup" onClick={p.onCheckWatcher} disabled={p.busy}>
                Check it works
              </Button>
            </div>
            {p.watcherResult ? (
              <p role="status" className="wrap">
                {p.watcherResult}
              </p>
            ) : null}
          </details>
        </>
      )}
    </section>
  );
}
