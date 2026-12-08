"use client";

/**
 * BP-14 "LinkedIn to send" (SCREENS_SPEC §3b): each due LinkedIn step with the person, the
 * approved message, "Copy message and open LinkedIn", "Mark sent" and "They replied", and the
 * assisted pastes used today against the limit. The app never touches LinkedIn: it copies, opens
 * the profile the founder asked for (noopener), and the founder presses Send (GC-H1). canCopy is
 * checked at render (blocked items show their reason and no Copy button) and again on click.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import { Button } from "@/components/ds/Button";
import { StatusLine } from "@/components/ds/StatusLine";
import { UndoToast } from "@/components/ds/UndoToast";
import { NameText } from "@/components/ds/NameText";
import { linkedinToSend, linkedinSettings, pasteCountToday, dayStartOf, linkedinTablesReady, type LinkedInItem } from "@/lib/linkedin/list";
import { copyAndOpen, copyText, openProfile, COPIED_MESSAGE } from "@/lib/linkedin/copy-open";
import { markCopied, linkedinMarkSent as markSent, undoMarkSent, linkedinTheyReplied as theyReplied, acceptAssistNotice, recordExtensionPaste } from "@/lib/linkedin/actions";
import { offeredActions, buildPending, RISK_NOTICE, PASTED_STATUS, PASTE_REMINDER, READY_STATUS, browserFamily, type BrowserFamily } from "@/lib/linkedin/assist";
import type { ExtensionBridge } from "@/lib/linkedin/extension-bridge";

const owner = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
/** window.open with noopener always returns null, so a blocked pop-up is told apart by focus: an
 * opened tab takes it, a blocked one leaves this page focused and visible. */
async function openNoopener(url: string): Promise<boolean | null> {
  const w = window.open(url, "_blank", "noopener");
  if (w) return true;
  await new Promise((r) => setTimeout(r, 400));
  return document.visibilityState === "hidden" || !document.hasFocus() ? true : null;
}

const STALE_TAB = "This list changed in another tab, so this was refused. Reload the page to see the latest.";

const idem = (label: string) => `li-${label}-${crypto.randomUUID()}`;

interface Loaded {
  items: LinkedInItem[];
  cap: number;
  pastesToday: number;
  noticeAccepted: boolean;
}

export function LinkedInScreen({ db, ws, nowMs, bridge }: { db: Db; ws: string; nowMs: () => number; bridge: ExtensionBridge }) {
  const [ready, setReady] = useState<boolean | null>(null);
  const [data, setData] = useState<Loaded | null>(null);
  const [status, setStatus] = useState("");
  const [fallback, setFallback] = useState<{ stepId: string; text: string; profileUrl: string | null; copy: boolean; open: boolean } | null>(null);
  const [undo, setUndo] = useState<{ stepId: string; name: string } | null>(null);
  const [replyFor, setReplyFor] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [savedReplies, setSavedReplies] = useState<Array<{ name: string; text: string }>>([]);
  const [installed, setInstalled] = useState(false);
  const [browser, setBrowser] = useState<BrowserFamily>("other");
  const [showInstall, setShowInstall] = useState(false);
  const [notice, setNotice] = useState(false);
  const [understood, setUnderstood] = useState(false);
  const [pasted, setPasted] = useState<Record<string, boolean>>({});
  const [waiting, setWaiting] = useState<string | null>(null);
  const [handedOver, setHandedOver] = useState<Record<string, boolean>>({});
  const busy = useRef(false);
  // Another tab of the app changed the list (an opt-out, a reply, a copy): this tab's copy of the
  // database is stale, so its buttons refuse until it reloads (GC-J2 "refused from a stale tab").
  const stale = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel("gtm-linkedin");
    ch.onmessage = () => {
      stale.current = true;
    };
    channel.current = ch;
    return () => ch.close();
  }, []);
  const notifyOtherTabs = () => channel.current?.postMessage({ type: "changed" });
  const refusedIfStale = (): boolean => {
    if (!stale.current) return false;
    setStatus(STALE_TAB);
    return true;
  };

  const load = useCallback(async () => {
    if (!(await linkedinTablesReady(db))) {
      setReady(false);
      return;
    }
    const now = nowMs();
    const [items, settings, pastesToday] = await Promise.all([
      linkedinToSend(db, ws, { nowMs: now }),
      linkedinSettings(db, ws),
      pasteCountToday(db, ws, dayStartOf(now)),
    ]);
    setData({ items, cap: settings.cap, pastesToday, noticeAccepted: !!settings.noticeAcceptedAt });
    setReady(true);
  }, [db, ws, nowMs]);

  useEffect(() => {
    void load();
    setBrowser(browserFamily(navigator.userAgent));
    void bridge.installed().then(setInstalled);
  }, [load, bridge]);

  // Reports from the extension: each "pasted" is logged by the app, which owns the count.
  const drainReports = useCallback(async () => {
    const reports = await bridge.reports();
    for (const r of reports) {
      const res = await recordExtensionPaste(db, owner(ws), { stepId: r.stepId, extensionVersion: r.version, idempotencyId: idem("paste"), nowMs: nowMs() });
      if (res.ok) {
        setPasted((p) => ({ ...p, [r.stepId]: true }));
        setStatus(PASTE_REMINDER);
      } else setStatus(res.message);
    }
    if (reports.length) {
      setWaiting(null);
      await load();
    }
  }, [bridge, db, ws, nowMs, load]);

  // A handed-over message the founder may no longer copy (opt-out, reply, pause) is taken back
  // from the paste helper at once, so it can't reach the LinkedIn box (BP-14 review, D499).
  useEffect(() => {
    if (!waiting || !data) return;
    const item = data.items.find((i) => i.stepId === waiting);
    if (item && item.verdict.ok) return;
    void bridge.clear();
    setWaiting(null);
  }, [waiting, data, bridge]);

  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => void drainReports(), 1000);
    return () => clearInterval(t);
  }, [waiting, drainReports]);

  const guard = async (fn: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await fn();
    } catch (e) {
      setStatus(`Something went wrong: ${e instanceof Error ? e.message : String(e)}. Nothing was sent.`);
    } finally {
      busy.current = false;
    }
  };

  const onCopyOpen = (item: LinkedInItem) =>
    guard(async () => {
      if (refusedIfStale()) return;
      // Re-check on click (GC-J2): a stale tab never copies for someone who opted out.
      const fresh = (await linkedinToSend(db, ws, { nowMs: nowMs() })).find((i) => i.stepId === item.stepId);
      if (!fresh || !fresh.verdict.ok) {
        setStatus(fresh && !fresh.verdict.ok ? fresh.verdict.message : "You can't copy this any more: the person opted out or the step stopped.");
        await load();
        return;
      }
      const out = await copyAndOpen({
        text: fresh.message,
        profileUrl: fresh.profileUrl,
        clipboard: navigator.clipboard,
        open: openNoopener,
      });
      if (out.copied) {
        await markCopied(db, owner(ws), { stepId: item.stepId, method: "copy_open", idempotencyId: idem("copy"), nowMs: nowMs() });
        notifyOtherTabs();
      }
      setFallback(out.fallback.copyButton || out.fallback.openButton ? { stepId: item.stepId, text: fresh.message, profileUrl: fresh.profileUrl, copy: out.fallback.copyButton, open: out.fallback.openButton } : null);
      setStatus(out.message);
      await load();
    });

  const onFallbackCopy = () =>
    guard(async () => {
      if (!fallback || refusedIfStale()) return;
      if (await copyText(navigator.clipboard, fallback.text)) {
        await markCopied(db, owner(ws), { stepId: fallback.stepId, method: "manual", idempotencyId: idem("copy"), nowMs: nowMs() });
        setStatus(fallback.profileUrl ? "Copied. Now press Open profile, paste it and press Send." : COPIED_MESSAGE);
        await load();
      } else setStatus("Still can't copy: select the text in the box and copy it yourself.");
    });

  const onFallbackOpen = () =>
    guard(async () => {
      if (!fallback?.profileUrl) return;
      const ok = await openProfile(openNoopener, fallback.profileUrl);
      setStatus(ok ? "Profile opened. Paste the message and press Send." : "The pop-up was blocked again. Allow pop-ups for this site, then try once more.");
    });

  const onMarkSent = (item: LinkedInItem) =>
    guard(async () => {
      if (refusedIfStale()) return;
      const r = await markSent(db, owner(ws), { stepId: item.stepId, idempotencyId: idem("sent"), nowMs: nowMs() });
      if (!r.ok) return setStatus(r.message);
      notifyOtherTabs();
      setUndo({ stepId: item.stepId, name: item.personName });
      setFallback(null);
      setStatus(`Marked sent to ${item.personName}.`);
      await load();
    });

  const onUndo = () =>
    guard(async () => {
      if (!undo) return;
      const r = await undoMarkSent(db, owner(ws), { stepId: undo.stepId, idempotencyId: idem("undo") });
      setUndo(null);
      setStatus(r.ok ? "Back on the list." : r.message);
      await load();
    });

  const onSaveReply = (item: LinkedInItem) =>
    guard(async () => {
      if (refusedIfStale()) return;
      // The form closes while saving, so the reply shows on screen only once it is stored.
      const text = replyText;
      setReplyFor(null);
      setStatus("Saving the reply…");
      const r = await theyReplied(db, owner(ws), { stepId: item.stepId, text, idempotencyId: idem("reply"), nowMs: nowMs() });
      if (!r.ok) {
        setReplyFor(item.stepId);
        return setStatus(r.message);
      }
      setSavedReplies((s) => [...s, { name: item.personName, text: text.trim() }]);
      setReplyText("");
      notifyOtherTabs();
      setStatus(r.data?.optOut ? `${item.personName} asked to stop. They're removed from all outreach.` : `Reply saved. ${item.personName}'s other steps are stopped.`);
      await load();
    });

  const onEnable = () => {
    if (!installed) return setShowInstall((v) => !v);
    setUnderstood(false);
    setNotice(true);
  };

  const onAccept = () =>
    guard(async () => {
      const r = await acceptAssistNotice(db, owner(ws), { understood, idempotencyId: idem("notice"), nowMs: nowMs() });
      if (!r.ok) return setStatus(r.message);
      setNotice(false);
      setStatus("Assisted paste is on. Copy and open still works.");
      await load();
    });

  const onPasteForMe = (item: LinkedInItem) =>
    guard(async () => {
      if (!data || refusedIfStale()) return;
      const fresh = (await linkedinToSend(db, ws, { nowMs: nowMs() })).find((i) => i.stepId === item.stepId);
      if (!fresh || !fresh.verdict.ok) {
        setStatus(fresh && !fresh.verdict.ok ? fresh.verdict.message : "You can't paste this any more.");
        return load();
      }
      const ok = await bridge.handOver(buildPending({ stepId: item.stepId, text: fresh.message, cap: data.cap, todayCount: data.pastesToday }));
      if (!ok) return setStatus("The paste helper didn't answer. Use Copy message and open LinkedIn instead.");
      await markCopied(db, owner(ws), { stepId: item.stepId, method: "extension", idempotencyId: idem("handover"), nowMs: nowMs() });
      setStatus("Handed to the paste helper.");
      setHandedOver((h) => ({ ...h, [item.stepId]: true }));
      setWaiting(item.stepId);
      await load();
    });

  if (ready === false) {
    return (
      <>
        <h1>LinkedIn to send</h1>
        <p className="wrap">LinkedIn messages appear here once an account&rsquo;s plan is approved. You always press Send yourself.</p>
      </>
    );
  }
  if (!data) {
    return (
      <>
        <h1>LinkedIn to send</h1>
        <StatusLine message="Loading your LinkedIn list…" />
      </>
    );
  }

  const offer = offeredActions({ noticeAccepted: data.noticeAccepted, extensionInstalled: installed, browser, cap: data.cap, pastesToday: data.pastesToday });
  const showEnable = browser === "chromium" && (!data.noticeAccepted || !installed);

  return (
    <>
      <h1>LinkedIn to send</h1>
      <p className="wrap">Copy each message, paste it in LinkedIn and press Send yourself. Then mark it sent here.</p>
      <p className="wrap muted">
        Assisted pastes today: <span className="num">{data.pastesToday} of {data.cap}</span>
      </p>
      {showEnable ? (
        <p>
          <Button contract="LI.assist.enable" ariaExpanded={!installed ? showInstall : undefined} onClick={onEnable}>
            Turn on assisted paste
          </Button>
        </p>
      ) : null}
      {showInstall && !installed ? (
        <div className="card wrap">
          <h2>Install the paste helper (optional)</h2>
          <ol>
            <li>Download the helper folder from this project&rsquo;s code page (it&rsquo;s free).</li>
            <li>In Chrome, Edge or Brave open the Extensions page and switch on Developer mode.</li>
            <li>Press Load unpacked and choose the helper folder, then reload this page.</li>
          </ol>
          <p>Copy and open works without it.</p>
        </div>
      ) : null}
      {notice ? (
        <NoticeDialog
          cap={data.cap}
          understood={understood}
          onUnderstood={setUnderstood}
          onAccept={onAccept}
          onDecline={() => {
            setNotice(false);
            setStatus("Assisted paste stays off.");
          }}
        />
      ) : null}
      {data.items.length === 0 ? <p className="empty-status">All clear</p> : null}
      <ul className="stack li-list">
        {data.items.map((item) => (
          <li key={item.stepId} className="card li-item">
            <h2 className="wrap">
              <NameText text={item.personName} />
            </h2>
            <p className="wrap muted">
              {item.personTitle ? <NameText text={item.personTitle} /> : null}
              {item.personTitle ? " · " : null}
              <NameText text={item.company} />
            </p>
            <p className="wrap li-message">{item.message}</p>
            {handedOver[item.stepId] ? <p className="wrap">{READY_STATUS}</p> : null}
            {pasted[item.stepId] || item.status === "pasted" ? <p className="wrap">{PASTED_STATUS}</p> : null}
            {item.verdict.ok ? (
              <div className="stack">
                <Button contract="LI.copy_open" primary onClick={() => void onCopyOpen(item)}>
                  {item.buttonLabel}
                </Button>
                {offer.pasteForMe && item.status !== "pasted" ? (
                  <Button contract="LI.assist.paste" onClick={() => void onPasteForMe(item)}>
                    Paste for me
                  </Button>
                ) : null}
                {item.status === "to_paste" || item.status === "pasted" ? (
                  <Button contract="LI.mark_sent" onClick={() => void onMarkSent(item)}>
                    Mark sent
                  </Button>
                ) : null}
              </div>
            ) : (
              <p className="wrap">{item.verdict.message}</p>
            )}
            {fallback && fallback.stepId === item.stepId ? (
              <div className="stack">
                <label htmlFor={`li-text-${item.stepId}`}>Message to paste</label>
                <textarea id={`li-text-${item.stepId}`} readOnly value={fallback.text} rows={4} />
                {fallback.copy ? (
                  <Button contract="LI.copy_open" onClick={() => void onFallbackCopy()}>
                    Copy
                  </Button>
                ) : null}
                {fallback.open && fallback.profileUrl ? (
                  <Button contract="CMP.li.open_profile" onClick={() => void onFallbackOpen()}>
                    Open profile
                  </Button>
                ) : null}
              </div>
            ) : null}
            {replyFor === item.stepId ? (
              <div className="stack">
                <label htmlFor={`li-reply-${item.stepId}`}>Paste their reply</label>
                <textarea id={`li-reply-${item.stepId}`} value={replyText} rows={4} onChange={(e) => setReplyText(e.target.value)} />
                <Button contract="LI.they_replied" primary onClick={() => void onSaveReply(item)}>
                  Save reply
                </Button>
                <Button contract="CMP.li.reply_cancel" onClick={() => setReplyFor(null)}>
                  Cancel
                </Button>
              </div>
            ) : (
              <Button
                contract="LI.they_replied"
                onClick={() => {
                  setReplyFor(item.stepId);
                  setReplyText("");
                }}
              >
                They replied
              </Button>
            )}
          </li>
        ))}
      </ul>
      {savedReplies.length ? (
        <section aria-labelledby="li-replies-h">
          <h2 id="li-replies-h">Replies you added</h2>
          {savedReplies.map((r, i) => (
            <div key={i} className="card wrap">
              <p className="label">
                <NameText text={r.name} />
              </p>
              <p className="wrap">{r.text}</p>
            </div>
          ))}
        </section>
      ) : null}
      {undo ? <UndoToast message={`Marked sent to ${undo.name}.`} undo={{ contract: "CMP.undo", label: "Undo" }} onUndo={() => void onUndo()} onClose={() => setUndo(null)} /> : null}
      <StatusLine message={status} />
    </>
  );
}

function NoticeDialog(p: { cap: number; understood: boolean; onUnderstood: (v: boolean) => void; onAccept: () => void; onDecline: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog ref={ref} className="report-dialog" aria-labelledby="li-notice-h" onCancel={p.onDecline}>
      <h2 id="li-notice-h">{RISK_NOTICE.title}</h2>
      {RISK_NOTICE.paragraphs(p.cap).map((t) => (
        <p key={t.slice(0, 20)} className="wrap">
          {t}
        </p>
      ))}
      <p>
        <input id="li-notice-ok" type="checkbox" checked={p.understood} onChange={(e) => p.onUnderstood(e.target.checked)} />{" "}
        <label htmlFor="li-notice-ok">{RISK_NOTICE.checkbox}</label>
      </p>
      <div className="stack">
        <Button contract="LI.assist.enable" primary disabled={!p.understood} onClick={p.onAccept}>
          {RISK_NOTICE.accept}
        </Button>
        <Button contract="CMP.li.notice_decline" onClick={p.onDecline}>
          {RISK_NOTICE.decline}
        </Button>
      </div>
    </dialog>
  );
}
