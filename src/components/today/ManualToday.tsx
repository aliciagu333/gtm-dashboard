"use client";

/**
 * Today's manual path ("Copy and send yourself", F-S4-01, GC-D7) and the region question
 * (F-S4-09, GC-F3). Contract rows MANUAL.copy, MANUAL.mark_sent, MANUAL.replied, REGION.ask.
 *
 * - "Copy email" copies the whole email with its footer, then shows "Copied" and "Open your
 *   email app"; a blocked clipboard shows the text to select with "Copy failed, select and copy".
 * - "Mark sent" shows "Sent" with the time; the header counts today against the daily cap.
 * - "They replied" takes the pasted reply (an empty paste is refused with its reason) and the
 *   account's follow-ups stop.
 * - While yesterday's "Any replies to these?" is unanswered, Copy is disabled with the reason.
 * - BP-13 (MANUAL.check, GC-D7): "Did anyone reply or ask you to stop?" for each item sent by
 *   hand, shown first; "No" closes it, "Yes, paste it" captures their reply (a stop request
 *   opts them out at once). Copy waits until every question is answered.
 * - "Where is {name}?" asks the Owner (US / UK / EU / Canada / Other); the AI never guesses.
 */
import { useEffect, useId, useRef, useState } from "react";
import type { ManualApi, ManualItem, ManualView, ReplyCheckItem } from "@/lib/app/manual-view";
import { CopyEmailPanel, type CopyState } from "../manual/CopyEmailPanel";
import { FieldError } from "../ds/FieldError";

const REGIONS = [
  { value: "us", label: "US" },
  { value: "uk", label: "UK" },
  { value: "eu", label: "EU" },
  { value: "ca", label: "Canada" },
  { value: "other", label: "Other" },
] as const;

const timeOf = (ms: number): string => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(ms);

/**
 * True once this part of the page has stopped moving (D283). The header, tip and Needs-you cells
 * above load one after another and pushed "Copy email" down about 200 px under an early click.
 * It keeps its place, unseen, until it has been still for a second: at most about six seconds once
 * storage has opened (or failed to).
 */
const STILL_TICKS = 20;
const MOST_TICKS = 120;
function useStill() {
  const ref = useRef<HTMLDivElement>(null);
  const [still, setStill] = useState(false);
  useEffect(() => {
    let top = NaN;
    let same = 0;
    let ticks = 0;
    const timer = setInterval(() => {
      if (!document.body.dataset.storage || !ref.current) return;
      const now = Math.round(ref.current.getBoundingClientRect().top + window.scrollY);
      same = now === top ? same + 1 : 0;
      top = now;
      if (same < STILL_TICKS && (ticks += 1) < MOST_TICKS) return;
      clearInterval(timer);
      setStill(true);
    }, 50);
    return () => clearInterval(timer);
  }, []);
  return { ref, still };
}

export function ManualToday({ api, initial }: { api: ManualApi; initial: ManualView }) {
  const [view, setView] = useState<ManualView>(initial);
  const [status, setStatus] = useState("");
  const reload = async () => setView(await api.load());
  const { ref, still } = useStill();

  return (
    <div ref={ref} className={still ? undefined : "held-still"}>
      {view.regions.length ? (
        <div className="asks">
          {view.regions.map((q) => (
            <RegionQuestion key={q.personId} api={api} personId={q.personId} name={q.name} onDone={reload} onMessage={setStatus} />
          ))}
        </div>
      ) : null}
      {view.manual && view.replyChecks.length > 0 ? <ReplyItemsCheck api={api} items={view.replyChecks} onDone={reload} onMessage={setStatus} /> : null}
      {view.manual && (view.items.length > 0 || view.checkOpen) ? (
        <section className="card manual" aria-labelledby="manual-h">
          <h2 id="manual-h">Copy and send</h2>
          <p className="note wrap">{`Today ${view.sentToday} of ${view.cap} emails sent`}</p>
          {view.items.length > 0 ? (
            <ul className="manual-list">
              {view.items.map((i) => (
                <ManualRow key={i.stepId} api={api} item={i} blockedReason={view.checkOpen ? view.checkReason : null} onChanged={reload} />
              ))}
            </ul>
          ) : null}
          {view.checkOpen && (view.checkItems.length > 0 || view.replyChecks.length === 0) ? <ReplyCheck api={api} items={view.checkItems} onDone={reload} onMessage={setStatus} /> : null}
        </section>
      ) : null}
      {status ? <p className="wrap">{status}</p> : null}
    </div>
  );
}

function RegionQuestion({
  api,
  personId,
  name,
  onDone,
  onMessage,
}: {
  api: ManualApi;
  personId: string;
  name: string;
  onDone: () => Promise<void>;
  onMessage: (m: string) => void;
}) {
  const id = useId();
  const busy = useRef(false);
  const pickRegion = async (region: (typeof REGIONS)[number]["value"]) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await api.setRegion(personId, region);
      if (r.ok) await onDone();
      else onMessage(r.message);
    } finally {
      busy.current = false;
    }
  };
  const headingId = `${id}-h`;
  return (
    <section className="ask-row" aria-labelledby={headingId}>
      <div className="ask-text">
        <h2 id={headingId} className="wrap">{`Where is ${name}?`}</h2>
        <p className="note wrap">We never guess. Emails to them wait until you answer.</p>
      </div>
      <div className="ask-choices">
        {REGIONS.map((r) => (
          <button key={r.value} type="button" className="btn btn-sm" data-contract="REGION.ask" onClick={() => void pickRegion(r.value)}>
            {r.label}
          </button>
        ))}
      </div>
    </section>
  );
}

function ManualRow({
  api,
  item,
  blockedReason,
  onChanged,
}: {
  api: ManualApi;
  item: ManualItem;
  blockedReason: string | null;
  onChanged: () => Promise<void>;
}) {
  const id = useId();
  const [copied, setCopied] = useState<{ subject: string; text: string; state: CopyState } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const busy = useRef(false);

  const run = async (fn: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await fn();
    } finally {
      busy.current = false;
    }
  };

  const copy = () =>
    run(async () => {
      setMessage(null);
      let resolveText: (t: string) => void = () => undefined;
      let rejectText: (e: unknown) => void = () => undefined;
      const text = new Promise<string>((res, rej) => {
        resolveText = res;
        rejectText = rej;
      });
      // Start the clipboard write inside the click, then compose the email (keeps user activation).
      const clip = api.writeClipboard(text).then(
        () => true,
        () => false,
      );
      const r = await api.copy(item.stepId);
      if (!r.ok) {
        rejectText(new Error(r.message));
        await clip;
        setMessage(r.message);
        return;
      }
      resolveText(r.data.text);
      const ok = await clip;
      setCopied({ subject: r.data.subject, text: r.data.text, state: ok ? "copied" : "copy_failed" });
    });

  const markSent = () =>
    run(async () => {
      const r = await api.markSent(item.stepId);
      if (!r.ok) setMessage(r.message);
      else {
        setCopied(null);
        await onChanged();
      }
    });

  const reasonId = `${id}-reason`;
  const sent = item.status === "marked_sent";
  return (
    <li className="manual-item">
      <p className="manual-who wrap">
        <strong>{item.personName}</strong>
        {item.company ? ` at ${item.company}` : ""}
      </p>
      <p className="wrap">{item.subject}</p>
      {sent ? (
        <p className="status status-green">
          <span className="status-dot" aria-hidden="true" />
          {item.sentAtMs !== null ? `Sent at ${timeOf(item.sentAtMs)}` : "Sent"}
        </p>
      ) : null}
      {!sent ? (
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            data-contract="MANUAL.copy"
            disabled={blockedReason !== null}
            aria-describedby={blockedReason !== null ? reasonId : undefined}
            onClick={() => void copy()}
          >
            Copy email
          </button>
          {item.status === "pasted" || copied ? (
            <button type="button" className="btn" data-contract="MANUAL.mark_sent" onClick={() => void markSent()}>
              Mark sent
            </button>
          ) : null}
        </div>
      ) : null}
      {!sent && blockedReason !== null ? (
        <p id={reasonId} className="note wrap">
          {blockedReason}
        </p>
      ) : null}
      {copied ? <CopyEmailPanel subject={copied.subject} text={copied.text} state={copied.state} to={item.personEmail} /> : null}
      {message ? <p className="field-error wrap">{message}</p> : null}
      {sent ? <RepliedBox api={api} item={item} onChanged={onChanged} /> : null}
    </li>
  );
}

function RepliedBox({ api, item, onChanged }: { api: ManualApi; item: ManualItem; onChanged: () => Promise<void> }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const boxId = `${id}-reply`;

  if (item.replyText !== null) {
    return (
      <div className="manual-reply">
        <p className="note wrap">They replied. Their follow-ups are stopped.</p>
        <p className="manual-copy-body wrap">{item.replyText}</p>
      </div>
    );
  }

  const save = async () => {
    if (busy.current) return;
    if (!text.trim()) {
      setError("Paste their reply so we can read it");
      return;
    }
    busy.current = true;
    try {
      const r = await api.replied(item.stepId, text);
      if (r.ok) {
        setError(null);
        await onChanged();
      } else setError(r.message);
    } finally {
      busy.current = false;
    }
  };

  return (
    <div className="manual-reply">
      <button type="button" className="btn" data-contract="MANUAL.replied" aria-expanded={open} aria-controls={`${boxId}-panel`} onClick={() => setOpen((o) => !o)}>
        They replied
      </button>
      <div id={`${boxId}-panel`} className="setup-field" hidden={!open}>
        <label htmlFor={boxId}>Their reply</label>
        <textarea
          id={boxId}
          className="text-area"
          rows={4}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${boxId}-error` : undefined}
        />
        {error ? <FieldError fieldId={boxId} message={error} /> : null}
        <div className="action-row">
          <button type="button" className="btn btn-primary" data-contract="MANUAL.replied" onClick={() => void save()}>
            Save reply
          </button>
        </div>
      </div>
    </div>
  );
}

function ReplyCheck({
  api,
  items,
  onDone,
  onMessage,
}: {
  api: ManualApi;
  items: ManualItem[];
  onDone: () => Promise<void>;
  onMessage: (m: string) => void;
}) {
  const busy = useRef(false);
  const answer = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const r = await api.answerCheck();
      if (r.ok) await onDone();
      else onMessage(r.message);
    } finally {
      busy.current = false;
    }
  };
  return (
    <div className="manual-check" role="group" aria-labelledby="manual-check-h">
      <h3 id="manual-check-h">Any replies to these?</h3>
      <p className="note wrap">Check your inbox for replies to the emails you sent before today. If someone asked you to stop, tell us here.</p>
      <ul className="manual-list">
        {items.map((i) => (
          <li key={i.stepId} className="manual-item">
            <p className="manual-who wrap">
              <strong>{i.personName}</strong>
              {i.company ? ` at ${i.company}` : ""}
            </p>
            <RepliedBox api={api} item={i} onChanged={onDone} />
          </li>
        ))}
      </ul>
      <div className="action-row">
        <button type="button" className="btn" data-contract="MANUAL.replied" onClick={() => void answer()}>
          No replies yet
        </button>
      </div>
    </div>
  );
}

/** BP-13 (MANUAL.check): one question per item sent by hand; an answered item leaves at once. */
function ReplyItemsCheck({
  api,
  items,
  onDone,
  onMessage,
}: {
  api: ManualApi;
  items: ReplyCheckItem[];
  onDone: () => Promise<void>;
  onMessage: (m: string) => void;
}) {
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const open = items.filter((i) => !answered.has(i.checkId));
  if (open.length === 0) return null;
  const answer = async (checkId: string, a: "none_yet" | "replied", text?: string): Promise<string | null> => {
    // Leaves the list as soon as it is pressed; comes back with the reason if the answer fails.
    setAnswered((s) => new Set(s).add(checkId));
    const r = await api.answerItem(checkId, a, text);
    if (!r.ok) {
      setAnswered((s) => {
        const n = new Set(s);
        n.delete(checkId);
        return n;
      });
      onMessage(r.message);
      return r.message;
    }
    if (r.data.optedOut) onMessage(`${r.data.name} asked to stop and is opted out. They won't be contacted again.`);
    else if (a === "replied") onMessage(`Saved ${r.data.name}'s reply. Their follow-ups are stopped.`);
    await onDone();
    return null;
  };
  return (
    <section className="card manual" aria-labelledby="manual-reply-check-h">
      <h2 id="manual-reply-check-h">Did anyone reply or ask you to stop?</h2>
      <p className="note wrap">Check your inbox for each email you sent yourself. Copy waits until you answer.</p>
      <ul className="manual-list">
        {open.map((i) => (
          <ReplyItem key={i.checkId} item={i} onAnswer={answer} />
        ))}
      </ul>
    </section>
  );
}

function ReplyItem({ item, onAnswer }: { item: ReplyCheckItem; onAnswer: (checkId: string, a: "none_yet" | "replied", text?: string) => Promise<string | null> }) {
  const id = useId();
  const [pasting, setPasting] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const boxId = `${id}-reply`;
  const send = async (a: "none_yet" | "replied") => {
    if (busy.current) return;
    if (a === "replied" && !text.trim()) {
      setError("Paste their reply so we can read it");
      return;
    }
    busy.current = true;
    try {
      setError(await onAnswer(item.checkId, a, a === "replied" ? text : undefined));
    } finally {
      busy.current = false;
    }
  };
  return (
    <li className="manual-item" data-contract="MANUAL.check">
      <p className="manual-who wrap">
        <strong>{item.personName}</strong>
        {item.company ? ` at ${item.company}` : ""}
      </p>
      {item.subject ? <p className="wrap">{item.subject}</p> : null}
      <div className="action-row">
        <button type="button" className="btn" data-contract="MANUAL.replied" onClick={() => void send("none_yet")}>
          No
        </button>
        <button type="button" className="btn" data-contract="MANUAL.replied" aria-expanded={pasting} aria-controls={`${boxId}-panel`} onClick={() => setPasting((o) => !o)}>
          Yes, paste it
        </button>
      </div>
      <div id={`${boxId}-panel`} className="setup-field" hidden={!pasting}>
        <label htmlFor={boxId}>Their reply</label>
        <textarea
          id={boxId}
          className="text-area"
          rows={4}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${boxId}-error` : undefined}
        />
        {error ? <FieldError fieldId={boxId} message={error} /> : null}
        <div className="action-row">
          <button type="button" className="btn btn-primary" data-contract="MANUAL.replied" onClick={() => void send("replied")}>
            Save reply
          </button>
        </div>
      </div>
    </li>
  );
}
