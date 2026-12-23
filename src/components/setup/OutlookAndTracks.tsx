"use client";

/**
 * BP-26 on the setup page (and Outlook on Settings -> Sending):
 * - OutlookPanel: "Connect Outlook" (INBOX.outlook, Microsoft's popup, send + read only) and
 *   "Disconnect Outlook" (INBOX.outlook.off: the mailbox pauses and queued sends wait). A tenant
 *   that blocks apps gets a plain message and the send-by-hand path. The app says there is no
 *   Reply watcher on Outlook: replies are checked while the app is open and before each send.
 * - OtherChannels: warm intros, events and dinners, group chats, demo slots, each with its own
 *   checklist and next step (TRACK.channel, Tier 2).
 * Presentational: the page owns the database through OutlookApi (src/lib/app/outlook-view.ts).
 */
import { useCallback, useEffect, useState } from "react";
import { Button } from "../ds/Button";
import type { OutlookApi, OutlookView } from "@/lib/app/outlook-view";
import type { ChannelTrack } from "@/lib/setup/tracks";

const MANUAL_STEPS =
  "Send by hand: when an email is approved, copy it, paste it into a new Outlook message and send it yourself. Then press Mark sent so we keep counting and stop on replies.";

export function OutlookPanel({ api, view, onChange }: { api: OutlookApi; view: OutlookView; onChange: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const m = view.mailbox;
  const connected = !!m && !m.disconnected;

  const run = async (fn: () => Promise<{ ok: boolean; message: string; manualPath?: boolean }>) => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await fn();
      setMessage(r.message);
      setManual(!r.ok && r.manualPath === true);
      await onChange();
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="outlook-h">
      <h2 id="outlook-h">Outlook</h2>
      {connected ? (
        <>
          <p className="wrap">Sending from {m.address}.</p>
          <p className="wrap">{view.watcherNote}</p>
          <div className="action-row">
            <Button contract="INBOX.outlook.off" onClick={() => void run(() => api.disconnect(m.id))} disabled={busy}>
              Disconnect Outlook
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="wrap">Use Outlook or Microsoft 365 instead of Gmail. {view.why}</p>
          {m?.disconnected ? <p className="wrap">{m.address} is disconnected, so nothing sends from it.</p> : null}
          <div className="action-row">
            <Button contract="INBOX.outlook" primary onClick={() => void run(() => api.connect())} disabled={busy}>
              Connect Outlook
            </Button>
          </div>
        </>
      )}
      {message ? (
        <p role="status" className="wrap">
          {message}
        </p>
      ) : null}
      {manual ? (
        <>
          <div className="action-row">
            <Button contract="SETUP.outlook.manual" onClick={() => setShowManual((v) => !v)} ariaExpanded={showManual} ariaControls="outlook-manual">
              Send by hand instead
            </Button>
          </div>
          {showManual ? (
            <p id="outlook-manual" className="wrap">
              {MANUAL_STEPS}
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export function OtherChannels({ api, view, onChange }: { api: OutlookApi; view: OutlookView; onChange: () => Promise<void> }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // The box shows the founder's click at once; the saved state replaces it after the reload.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const tick = async (track: ChannelTrack, key: string, done: boolean) => {
    if (busy) return;
    setBusy(true);
    setPending((p) => ({ ...p, [`${track}:${key}`]: done }));
    try {
      const r = await api.tick(track, key, done);
      setError(r.ok ? null : r.message);
      await onChange();
    } finally {
      setPending((p) => {
        const next = { ...p };
        delete next[`${track}:${key}`];
        return next;
      });
      setBusy(false);
    }
  };
  return (
    <section aria-labelledby="channels-h">
      <h2 id="channels-h">Other channels</h2>
      <p className="wrap">Not everything is cold email. Each channel has a short checklist and one next step.</p>
      {error ? (
        <p role="alert" className="wrap">
          {error}
        </p>
      ) : null}
      {view.tracks.map((t) => (
        <section key={t.track} className="card" aria-labelledby={`track-${t.track}-h`}>
          <h3 id={`track-${t.track}-h`}>{t.label}</h3>
          <ul className="plain-list">
            {t.items.map((i) => (
              <li key={i.key}>
                <label>
                  <input type="checkbox" data-contract="TRACK.channel" checked={pending[`${t.track}:${i.key}`] ?? i.done} disabled={busy} onChange={(e) => void tick(t.track, i.key, e.target.checked)} /> {i.label}
                </label>
              </li>
            ))}
          </ul>
          <p className="wrap">
            Next step: <span data-testid="next-step">{t.nextStep}</span>
          </p>
        </section>
      ))}
    </section>
  );
}

/** Both panels on the setup page, reading their state once and after every change. */
export function SetupExtras({ api, outlook = true }: { api: OutlookApi; outlook?: boolean }) {
  // D269: the channel checklists are optional and long, so setup keeps them folded.
  const [view, setView] = useState<OutlookView | null>(null);
  const reload = useCallback(async () => setView(await api.load()), [api]);
  useEffect(() => {
    void reload();
  }, [reload]);
  if (!view) return null;
  return (
    <>
      {outlook ? <OutlookPanel api={api} view={view} onChange={reload} /> : null}
      <details>
        <summary>Other channels (optional)</summary>
        <OtherChannels api={api} view={view} onChange={reload} />
      </details>
    </>
  );
}

/** Settings -> Sending: the Outlook panel only. */
export function OutlookSettings({ api }: { api: OutlookApi }) {
  const [view, setView] = useState<OutlookView | null>(null);
  const reload = useCallback(async () => setView(await api.load()), [api]);
  useEffect(() => {
    void reload();
  }, [reload]);
  return view ? <OutlookPanel api={api} view={view} onChange={reload} /> : null;
}
