"use client";

/**
 * BP-11's setup steps (SCREENS_SPEC §2): step 6 "Inbox" (INBOX.manual), step 8 "Sending health"
 * (HEALTH.recheck, HEALTH.testmail, HEALTH.share) and step 9 "Legal" (LEGAL.save), plus the
 * setup tracker (TRACKER.item) that lists what still stops sending, each item linking to its fix.
 * Testing mode and Google Cloud steps are never shown. Every save goes through the action wrapper
 * (src/lib/app/setup-view.ts).
 */
import { useEffect, useRef, useState } from "react";
import type { HealthView, LegalValues, SendingSetupApi } from "@/lib/app/setup-types";
import type { DomainVerdict } from "@/lib/health/domain";
import type { TrackerItem } from "@/lib/setup/tracker";
import { Button } from "../ds/Button";
import { LegalIdentityForm } from "./LegalIdentityForm";

/** The manual path, stated plainly (SCREENS_SPEC §2 step 7). */
export const MANUAL_PATH_TEXT =
  "Your unsubscribe link works instantly. If someone asks you to stop by replying, you'll tell us in the daily check, and new sends wait until you do.";

/** "Connect Gmail" on the setup page itself (D269): the pop-up opens from this click. */
function GmailConnect({ api, onConnected }: { api: SendingSetupApi; onConnected?: () => void }) {
  const [address, setAddress] = useState(() => api.gmailAddress());
  const [ready, setReady] = useState(() => api.gmailReady());
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const connect = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await api.connectGmail();
      setError(r.ok ? null : r.message);
      if (r.ok) {
        setAddress(r.address);
        setReady(true);
        onConnected?.();
      }
    } finally {
      busy.current = false;
    }
  };
  if (!api.canConnectGmail) return null;
  const connected = address ? <p className="wrap" role="status">{`Gmail connected: ${address}`}</p> : null;
  if (ready) return connected;
  return (
    <>
      {connected}
      {address ? <p className="note wrap">Google asks you to confirm again after you leave the page. It is only needed to send.</p> : null}
      <div className="action-row">
        <Button contract="GMAIL.connect" primary={!address} onClick={() => void connect()}>
          {address ? "Reconnect Google" : "Sign in with Google"}
        </Button>
      </div>
      {error ? <p className="field-error wrap">{error}</p> : null}
    </>
  );
}

// ---- Step 6: Inbox -----------------------------------------------------------------------------

export function InboxStep({ api, onNext, onChanged }: { api: SendingSetupApi; onNext: () => void; onChanged: () => void }) {
  const [mode, setMode] = useState<"gmail" | "manual" | null | undefined>(undefined);
  const [message, setMessage] = useState<string | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    void api.sendMode().then(setMode);
  }, [api]);

  const choose = async (m: "gmail" | "manual") => {
    if (busy.current) return;
    busy.current = true;
    try {
      const msg = await api.chooseMode(m);
      if (msg !== null) {
        setMessage(msg);
        return;
      }
      setMessage(null);
      setMode(m);
      onChanged();
    } finally {
      busy.current = false;
    }
  };

  return (
    <section className="setup-step" aria-labelledby="step-inbox-h">
      <h2 id="step-inbox-h" tabIndex={-1}>
        How will you send?
      </h2>
      <p className="wrap">Nothing is ever sent without your approval.</p>
      <div className="setup-choices">
        <div className="card">
          <h3>Connect Gmail</h3>
          <p className="wrap">For a Google Workspace address. The app sends each approved email from your own Gmail and catches replies.</p>
          <div className="action-row">
            <Button contract="SETUP.inbox.gmail" onClick={() => void choose("gmail")}>
              Connect Gmail
            </Button>
          </div>
        </div>
        <div className="card">
          <h3>Copy and send yourself</h3>
          <p className="wrap">Works with any email. Each day you copy the approved emails and send them from your own email app.</p>
          <div className="action-row">
            <Button contract="INBOX.manual" primary={mode !== "gmail"} onClick={() => void choose("manual")}>
              Copy and send yourself
            </Button>
          </div>
        </div>
      </div>
      {mode === "manual" ? (
        <div className="card" role="group" aria-labelledby="inbox-manual-h">
          <h3 id="inbox-manual-h">You copy and send each email</h3>
          <p className="wrap">{MANUAL_PATH_TEXT}</p>
          <p className="wrap">Each day Today asks &ldquo;Any replies to these?&rdquo; about the emails you sent the day before.</p>
        </div>
      ) : null}
      {mode === "gmail" ? (
        <div className="card" role="group" aria-labelledby="inbox-gmail-h">
          <h3 id="inbox-gmail-h">Connect your Gmail</h3>
          <p className="wrap">Sign in with Google and allow send and read.</p>
          <GmailConnect api={api} onConnected={onChanged} />
        </div>
      ) : null}
      {message ? <p className="field-error wrap">{message}</p> : null}
      {mode ? (
        <div className="setup-nav">
          <Button contract="SETUP.next" primary onClick={onNext}>
            Continue
          </Button>
        </div>
      ) : null}
    </section>
  );
}

// ---- Step 8: Sending health --------------------------------------------------------------------

const RECORDS = [
  { key: "spf", name: "SPF" },
  { key: "dkim", name: "DKIM" },
  { key: "dmarc", name: "DMARC" },
] as const;

const STATUS_WORD: Record<string, { word: string; tone: string }> = {
  pass: { word: "Passes", tone: "status-green" },
  warn: { word: "Passes, with a note", tone: "status-amber" },
  fail: { word: "Needs a fix", tone: "status-red" },
  unknown: { word: "Not confirmed", tone: "status-amber" },
  na: { word: "N/A", tone: "status-grey" },
};

/** Each fact once (UI_COPY §6): a record's reason that only repeats the headline is not shown again. */
const sameText = (a: string, b: string | undefined): boolean => !!b && a.replace(/\.$/, "").trim() === b.replace(/\.$/, "").trim();

export function HealthStep({ api, onNext, onChanged }: { api: SendingSetupApi; onNext: () => void; onChanged: () => void }) {
  const [view, setView] = useState<HealthView | null>(null);
  const [verdict, setVerdict] = useState<DomainVerdict | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [testLine, setTestLine] = useState<string | null>(null);
  const [needsGmail, setNeedsGmail] = useState(false);
  const [steps, setSteps] = useState<string | null>(null);
  const busy = useRef(false);

  useEffect(() => {
    void api.health().then((v) => {
      setView(v);
      setVerdict(v.verdict);
    });
  }, [api]);

  const run = async (fn: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await fn();
    } finally {
      busy.current = false;
    }
  };

  const recheck = () =>
    run(async () => {
      setMessage(null);
      setSteps(null);
      const r = await api.recheck();
      if (r.ok) {
        setVerdict(r.verdict);
        onChanged();
      } else setMessage(r.message);
    });

  const sendTest = () =>
    run(async () => {
      setMessage(null);
      // D277: a page load drops Google's access, so this click asks for it again.
      if (api.canConnectGmail && api.gmailAddress() && !api.gmailReady()) {
        const c = await api.connectGmail();
        if (!c.ok) {
          setMessage(c.message);
          return;
        }
      }
      const msg = await api.sendTest();
      setNeedsGmail(msg !== null && api.gmailAddress() === null);
      if (msg !== null) {
        setMessage(msg);
        return;
      }
      setTestLine("Test sent — checking signature…");
      const r = await api.recheck();
      if (r.ok) {
        setVerdict(r.verdict);
        onChanged();
      } else setMessage(r.message);
      setTestLine("Test sent. Signing checked below.");
    });

  const share = () =>
    run(async () => {
      if (verdict) setSteps(await api.shareSteps(verdict));
    });

  // Continue: a gmail.com sender has nothing to check, so the N/A verdict is stored first.
  const next = () =>
    run(async () => {
      if (view?.freeGmail) {
        const r = await api.recheck();
        if (!r.ok) {
          setMessage(r.message);
          return;
        }
      }
      onNext();
    });

  if (!view) return <p className="setup-hint">Loading…</p>;
  const checked = verdict !== null;
  return (
    <section className="setup-step" aria-labelledby="step-health-h">
      <h2 id="step-health-h" tabIndex={-1}>
        Sending health
      </h2>
      <p className="wrap">
        {view.domain ? `We check that email from ${view.domain} reaches inboxes and can't be faked.` : "Sign in again so we know your address."}
      </p>
      {view.sendMode === "manual" ? (
        <p className="note wrap">You copy and send each email yourself, so this is a warning only. It never stops you.</p>
      ) : null}
      {verdict ? <p className="health-headline wrap">{verdict.headline}</p> : <p className="wrap">Not checked yet.</p>}
      <ul className="blocker-list">
        {RECORDS.map((r) => {
          const v = verdict ? verdict[r.key] : null;
          const s = v ? STATUS_WORD[v.status] ?? STATUS_WORD.unknown : null;
          return (
            <li key={r.key} className="blocker">
              <span className="blocker-label">{r.name}</span>
              <span className={`status ${s ? s.tone : "status-grey"}`}>
                <span className="status-dot" aria-hidden="true" />
                {s ? s.word : "Not checked"}
              </span>
              {v?.reason && !sameText(v.reason, verdict?.headline) ? <span className="blocker-reason wrap">{v.reason}</span> : null}
            </li>
          );
        })}
      </ul>
      {!view.freeGmail ? (
        <div className="action-row">
          <Button contract="HEALTH.recheck" primary={!checked} onClick={() => void recheck()}>
            Check again
          </Button>
          <Button contract="HEALTH.testmail" onClick={() => void sendTest()}>
            Send a test to myself
          </Button>
          {verdict && verdict.fixes.length > 0 ? (
            <Button contract="HEALTH.share" ariaExpanded={steps !== null} ariaControls="health-steps" onClick={() => void share()}>
              Send these steps to whoever set up your website
            </Button>
          ) : null}
        </div>
      ) : null}
      {testLine ? (
        <p className="wrap" role="status" aria-live="polite">
          {testLine}
        </p>
      ) : null}
      {steps !== null ? (
        <section id="health-steps" className="card" aria-labelledby="health-steps-h">
          <h3 id="health-steps-h">Steps to send</h3>
          <p className="note wrap">Copy these and send them to whoever manages your website or email.</p>
          <p className="manual-copy-body wrap">{steps}</p>
        </section>
      ) : null}
      {message ? <p className="field-error wrap">{message}</p> : null}
      {needsGmail || !view.domain ? (
        <GmailConnect
          api={api}
          onConnected={() => {
            setMessage(null);
            void api.health().then(setView);
          }}
        />
      ) : null}
      <div className="setup-nav">
        <Button contract="SETUP.next" primary={checked || view.freeGmail} onClick={() => void next()}>
          Continue
        </Button>
      </div>
    </section>
  );
}

// ---- Step 9: Legal -----------------------------------------------------------------------------

export function LegalStep({ api, onNext, onChanged }: { api: SendingSetupApi; onNext: () => void; onChanged: () => void }) {
  const [initial, setInitial] = useState<LegalValues | null | undefined>(undefined);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    void api.legal().then((v) => {
      setInitial(v);
      setSaved(v !== null);
    });
  }, [api]);
  if (initial === undefined) return <p className="setup-hint">Loading…</p>;
  return (
    <section className="setup-step" aria-labelledby="step-legal-h">
      <h2 id="step-legal-h" tabIndex={-1}>
        Your legal details
      </h2>
      <p className="wrap">Every email ends with who it&rsquo;s from and where you are. Nothing sends until this is filled in.</p>
      <LegalIdentityForm
        initial={initial}
        onSave={async (v) => {
          const r = await api.saveLegal(v);
          if (r.ok) {
            setSaved(true);
            onChanged();
          }
          return r;
        }}
      />
      {saved ? (
        <div className="setup-nav">
          <Button contract="SETUP.next" primary onClick={onNext}>
            Continue
          </Button>
        </div>
      ) : null}
    </section>
  );
}

// ---- The setup tracker -------------------------------------------------------------------------

/** In the wizard, an item whose fix is a setup step opens that step in place. */
export function SetupTracker({ api, version, onGo }: { api: SendingSetupApi; version: number; onGo: (stepId: string) => boolean }) {
  const [items, setItems] = useState<TrackerItem[] | null>(null);
  useEffect(() => {
    let live = true;
    void api.tracker().then((t) => {
      if (live) setItems(t);
    });
    return () => {
      live = false;
    };
  }, [api, version]);
  if (!items) return null;
  return (
    <section className="card" aria-labelledby="tracker-h">
      <h2 id="tracker-h">Before you can send</h2>
      <ul className="blocker-list">
        {items.map((i) => (
          <li key={i.key} className="blocker">
            <a
              className="blocker-label wrap"
              href={i.fixHref}
              data-contract="TRACKER.item"
              data-key={i.key}
              data-done={i.done ? "true" : "false"}
              onClick={(e) => {
                const step = /^\/setup\?step=([a-z0-9_]+)$/.exec(i.fixHref)?.[1];
                if (step && onGo(step)) e.preventDefault();
              }}
            >
              {i.label}
            </a>
            <span className={`status ${i.done ? "status-green" : i.blocking ? "status-amber" : "status-grey"}`}>
              <span className="status-dot" aria-hidden="true" />
              {i.done ? "Done" : i.blocking ? "Not yet" : "Optional"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
