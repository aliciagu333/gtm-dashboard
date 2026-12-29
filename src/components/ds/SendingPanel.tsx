"use client";

/**
 * Settings -> Sending (BP-03e). Connect Gmail (send + read only), reply capture health in
 * words, the send session ("Start sending" / "Keep sending"), one "Couldn't confirm this sent"
 * card per send Gmail could not confirm, the daily limit (BP-12a, lower only), and the optional
 * Reply watcher guide. Contracts: GMAIL.connect, CAPTURE.view, SEND.session.start,
 * SEND.unknown.decide, SEND.cap.lower, WATCHER.setup, SEND.pause.mailbox (BP-12b).
 * Presentational only: the Settings page owns the controller and the database.
 */
import { useState } from "react";
import { Button } from "./Button";
import { PauseConfirm } from "@/components/send/PauseConfirm";
import { trackUiAction } from "@/lib/app/ui-pending";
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
  /** BP-12a SEND.cap.lower: the daily limit field. */
  limitValue: string;
  limitError: string | null;
  limitStatus: string | null;
  onLimitChange: (v: string) => void;
  onLimitSave: () => void;
  /** BP-12b SEND.pause.mailbox: pause this mailbox (after the confirmation). */
  onPauseMailbox?: () => Promise<void>;
}

/**
 * BP-03e's "Couldn't confirm this sent" card (SEND.unknown.decide), shown on Settings -> Sending
 * and on Today (BP-12a). "Send again" goes through the send gate and is refused with its reason.
 */
export function UnconfirmedSendCard({
  send,
  busy,
  onDecide,
  level = 3,
}: {
  send: { id: string; recipient: string };
  busy: boolean;
  onDecide: (sendId: string, choice: "sent" | "send_again") => void;
  level?: 2 | 3;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <section className="card" aria-labelledby={`unconfirmed-${send.id}`}>
      <Heading id={`unconfirmed-${send.id}`}>Couldn&rsquo;t confirm this sent</Heading>
      <p className="wrap">
        Gmail didn&rsquo;t confirm the email to {send.recipient}, and it isn&rsquo;t in your Sent folder. Check Gmail, then tell us.
      </p>
      <div className="stack">
        <Button contract="SEND.unknown.decide" onClick={() => onDecide(send.id, "sent")} disabled={busy}>
          It was sent
        </Button>
        <Button contract="SEND.unknown.decide" onClick={() => onDecide(send.id, "send_again")} disabled={busy}>
          Send again
        </Button>
      </div>
    </section>
  );
}

/** Settings -> Sending: the daily limit, lower only (GC-B1, contract SEND.cap.lower). */
export function DailyLimit(p: Pick<SendingPanelProps, "limitValue" | "limitError" | "limitStatus" | "onLimitChange" | "onLimitSave" | "busy"> & {
  limit: { cap: number; max: number };
}) {
  return (
    <div data-contract="SEND.cap.lower" className="stack">
      <h3 id="daily-limit-h">Daily limit</h3>
      <p className="wrap">
        Now: {p.limit.cap} emails a day from this mailbox. Today it can send up to {p.limit.max}.
      </p>
      <label htmlFor="daily-limit-input">Emails a day</label>
      <input
        id="daily-limit-input"
        type="number"
        inputMode="numeric"
        min={0}
        max={p.limit.max}
        step={1}
        autoComplete="off"
        value={p.limitValue}
        onChange={(e) => p.onLimitChange(e.target.value)}
        aria-invalid={p.limitError ? true : undefined}
        aria-describedby={p.limitError ? "daily-limit-error" : "daily-limit-help"}
      />
      {p.limitError ? (
        <p id="daily-limit-error" className="field-error" role="alert">
          {p.limitError}
        </p>
      ) : null}
      <p id="daily-limit-help" className="wrap">
        You can lower it at any time. It rises on its own while your mailbox stays healthy: 10 a day at first, then 5 more
        every 3 clean days, up to 30.
      </p>
      <div className="stack">
        <Button contract="SEND.cap.lower" onClick={p.onLimitSave} disabled={p.busy}>
          Save limit
        </Button>
      </div>
      {p.limitStatus ? (
        <p role="status" className="wrap">
          {p.limitStatus}
        </p>
      ) : null}
    </div>
  );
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
  const [pauseOpen, setPauseOpen] = useState(false);
  const ownerPaused = s?.mailbox?.pausedReason === "owner";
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
          {/* D279: a connected mailbox can still be unusable (Gmail switched off in Google). */}
          <ConnectError message={p.connectError} admin={p.adminBlocked} />
          {ownerPaused ? (
            <p className="wrap" role="status">
              This mailbox is paused. Nothing goes out from it until you resume.
            </p>
          ) : s.mailbox!.pausedReason ? (
            <>
              <div className="stack">
                <Button contract="GMAIL.connect" primary onClick={p.onConnect} disabled={p.busy}>
                  Reconnect Gmail
                </Button>
              </div>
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
            {s.mailbox!.pausedReason && !ownerPaused ? <p className="wrap">Reconnect Gmail first, then you can start sending.</p> : null}
            {p.onPauseMailbox && !s.mailbox!.pausedReason ? (
              <Button contract="SEND.pause.mailbox" onClick={() => setPauseOpen(true)} disabled={p.busy}>
                Pause this mailbox
              </Button>
            ) : null}
          </div>
          <PauseConfirm
            open={pauseOpen}
            scope="mailbox"
            mailbox={s.mailbox!.address}
            busy={p.busy}
            onConfirm={() => {
              setPauseOpen(false);
              if (p.onPauseMailbox) void trackUiAction(p.onPauseMailbox());
            }}
            onCancel={() => setPauseOpen(false)}
          />
          {s.session ? <p className="wrap">Sending until {timeOf(s.session.untilMs, p.zone)}</p> : null}
          {s.limit ? (
            <DailyLimit
              limit={s.limit}
              limitValue={p.limitValue}
              limitError={p.limitError}
              limitStatus={p.limitStatus}
              onLimitChange={p.onLimitChange}
              onLimitSave={p.onLimitSave}
              busy={p.busy}
            />
          ) : null}
          {p.sessionError ? (
            <p role="alert" className="wrap">
              {p.sessionError}
            </p>
          ) : null}

          {s.unconfirmed.map((u) => (
            <UnconfirmedSendCard key={u.id} send={u} busy={p.busy} onDecide={p.onDecide} />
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
