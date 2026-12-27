"use client";

/**
 * Today → Needs you: replies (BP-15). Runs the reply handling for captured replies when it opens,
 * every minute, and whenever another tab or the reply check writes (db:changed), so an open
 * screen refreshes when something new arrives (GC-J6). Shows the in-app alert for positive
 * replies (ALERT.open, newest first, survives reload), "N opt-outs handled" (STRIP.optouts), and a
 * "Review reply" row per waiting reply that opens its card. Every write goes through BP-15's
 * actions; nothing here sends.
 */
import { EmptyState } from "@/components/ds/EmptyState";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { Transport } from "@/lib/ai/client";
import type { ReplySeedConfig } from "@/lib/app/replies-e2e";
import { NameText } from "@/components/ds/NameText";
import { PlainText } from "@/lib/ui/plain-text";
import { ReplyCard } from "./ReplyCard";
import type { ReplyCardData } from "@/lib/replies/cards";
import type { ReplyAlert } from "@/lib/replies/alerts";
import type { HandledOptOut } from "@/lib/replies/strip";
import type { ReplyIntent } from "@/lib/contracts/enums";
import { nowMs } from "@/lib/clock";
import { REPLY_TAB_ID } from "@/lib/replies/store";

const REFRESH_MS = 60_000;
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function RepliesSection({
  db,
  ws,
  zone,
  getKey,
  e2e = null,
  onCount,
  openParam = null,
  emptyState = false,
  readOnly = false,
  role = "owner",
  signedIn,
}: {
  /** Google has confirmed the founder in this page; approving a reply needs it (D277). */
  signedIn: boolean;
  db: Db;
  ws: string;
  zone: string;
  /** The founder's own Anthropic key (browser key store); used only when AI sorting is on. */
  getKey: () => Promise<string | null>;
  /** Playwright's reply fixtures (never set in normal use). */
  e2e?: ReplySeedConfig | null;
  onCount?: (n: number) => void;
  /** The search parameter naming a reply to open first (`/replies?id=`, `/?reply=` from a notification). */
  openParam?: "id" | "reply" | null;
  /**
   * The Replies page (D247, D249): the replies themselves, one card each with their message, and the
   * design's empty state when nothing waits. Today shows the summary cell instead.
   */
  emptyState?: boolean;
  /** A Viewer (SCREENS_SPEC §7, D255): who replied is shown, the reply itself and every action are not ("content private"). */
  readOnly?: boolean;
  /** The signed-in role (D255): reply actions run as this role, so only the Owner's approvals pass the Owner check. */
  role?: ActionContext["role"];
}) {
  const [cards, setCards] = useState<ReplyCardData[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [alerts, setAlerts] = useState<ReplyAlert[]>([]);
  const [optOuts, setOptOuts] = useState<HandledOptOut[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  // Read after mount (never in render: UI-36).
  useEffect(() => {
    if (!openParam || readOnly) return;
    const id = new URLSearchParams(window.location.search).get(openParam);
    if (id) setOpen(id);
  }, [openParam, readOnly]);
  // The version of each card the Owner is looking at. Another tab's change refreshes the list but
  // not an open card, so "Approve reply" checks what was shown ("Review again" otherwise, GC-A2).
  const [shown, setShown] = useState<Record<string, ReplyCardData>>({});
  const [showOptOuts, setShowOptOuts] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ replyId: string } | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [now, setNow] = useState(() => nowMs());
  const ctx: ActionContext = { role, ws, actorId: null };
  const running = useRef(false);
  const transport = useRef<Transport | null>(null);
  const seeded = useRef(false);
  const changedElsewhere = useRef(new Set<string>());
  const keyRef = useRef(getKey);
  useEffect(() => {
    keyRef.current = getKey;
  }, [getKey]);

  const deps = useCallback(async () => {
    const { provider } = await import("@/lib/contracts/providers");
    if (!transport.current) {
      transport.current = e2e
        ? (await import("@/lib/app/replies-e2e")).fakeRepliesTransport(e2e.seedReplies ?? [])
        : (await import("@/lib/ai/transport")).anthropicTransport(() => keyRef.current());
    }
    return { ai: { transport: transport.current, nowMs, sleep }, suppressor: provider("suppression-write"), nowMs: nowMs(), zone, bookingUrl: null };
  }, [e2e, zone]);

  const refresh = useCallback(async () => {
    const [{ replyCards }, { pendingReplyAlerts }, { optOutsHandledToday }] = await Promise.all([
      import("@/lib/replies/cards"),
      import("@/lib/replies/alerts"),
      import("@/lib/replies/strip"),
    ]);
    const list = await replyCards(db);
    setCards(list);
    setLoaded(true);
    setShown((prev) => {
      // Keep the version first shown even if a refresh briefly misses the card (another tab mid-write).
      const next: Record<string, ReplyCardData> = { ...prev };
      for (const c of list) next[c.replyId] = prev[c.replyId] ?? c;
      return next;
    });
    onCount?.(list.length);
    setAlerts(await pendingReplyAlerts(db));
    setOptOuts(await optOutsHandledToday(db, nowMs(), zone));
    setNow(nowMs());
    return list;
  }, [db, zone, onCount]);

  /** After the Owner's own change (or a "Review again"), the card shows the current version. */
  const reshow = useCallback(async (replyId: string) => {
    const list = await refresh();
    const c = list.find((x) => x.replyId === replyId);
    if (c) setShown((prev) => ({ ...prev, [replyId]: c }));
  }, [refresh]);

  const process = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      if (e2e && !seeded.current) {
        seeded.current = true;
        await (await import("@/lib/app/replies-e2e")).seedRepliesForE2E(db, ws, e2e, nowMs());
      }
      const { processCapturedReplies } = await import("@/lib/replies/handle");
      await processCapturedReplies(db, {
        ...(await deps()),
        notifyBrowser: (n) => {
          if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification(n.title);
        },
      });
      await refresh();
    } finally {
      running.current = false;
    }
  }, [db, deps, refresh]);

  useEffect(() => {
    void process();
    const t = setInterval(() => void process(), REFRESH_MS);
    let ch: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      ch = new BroadcastChannel("db:changed");
      ch.onmessage = (e: MessageEvent) => {
        // Each tab holds its own copy of the database, so another tab's edit to a reply can't be
        // seen here: mark it, and "Approve reply" then asks to review again (GC-A2).
        const d = e.data as { tables?: unknown; ids?: unknown; from?: unknown } | null;
        if (d && typeof d.from === "string" && d.from !== REPLY_TAB_ID && Array.isArray(d.tables) && d.tables.some((t) => t === "reply_drafts" || t === "message_bodies" || t === "replies")) {
          for (const id of Array.isArray(d.ids) ? d.ids : []) if (typeof id === "string") changedElsewhere.current.add(id);
        }
        void refresh();
      };
    }
    return () => {
      clearInterval(t);
      ch?.close();
    };
  }, [process, refresh]);

  const latest = cards.find((c) => c.replyId === open) ?? null;
  const card = latest ? (shown[latest.replyId] ?? latest) : null;
  const act = async (fn: () => Promise<{ ok: boolean; message?: string }>, after?: (ok: boolean) => void) => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await fn();
      if (!r.ok) setMessage(r.message ?? "That didn't work. Try again.");
      after?.(r.ok);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const nextAfter = (id: string) => {
    const rest = cards.filter((c) => c.replyId !== id);
    setOpen(rest[0]?.replyId ?? null);
  };

  const waiting = cards.length;
  const first = cards[0];
  return (
    <div
      className={
        emptyState
          ? "replies replies-page"
          : waiting
            ? card
              ? "replies needs-cell needs-cell-urgent needs-cell-wide"
              : "replies needs-cell needs-cell-urgent"
            : "replies needs-extra"
      }
    >
      {waiting && !emptyState ? (
        <>
          <div className="needs-cell-head">
            <span className="label">Replies</span>
            <span className="tag-first">Do first</span>
          </div>
          <p className="needs-num" aria-hidden="true">
            {waiting}
          </p>
          {first ? (
            <p className="needs-status wrap">
              {waiting === 1 ? "1 reply needs your answer" : `${waiting} replies need your answer`}
            </p>
          ) : null}
        </>
      ) : null}
      {emptyState && loaded && !waiting && alerts.length === 0 ? (
        <EmptyState
          status="No replies waiting"
          teach="When someone answers, their reply shows here with a drafted answer for you to approve."
          action={{ contract: "CMP.empty.action", label: "Review accounts", href: "/" }}
        />
      ) : null}
      {(readOnly ? [] : alerts).slice(0, 1).map((a) => (
        <p key={a.alertId} className="reply-alert wrap">
          <button
            type="button"
            className="btn btn-primary"
            data-contract="ALERT.open"
            onClick={() =>
              void act(
                async () => (await import("@/lib/replies/alerts")).markAlertSeen(db, ctx, { alertId: a.alertId }),
                () => setOpen(a.replyId),
              )
            }
          >
            {a.title}
          </button>
        </p>
      ))}

      {optOuts.length ? (
        <div className="reply-strip">
          <button type="button" className="btn btn-quiet" data-contract="STRIP.optouts" aria-expanded={showOptOuts} onClick={() => setShowOptOuts((v) => !v)}>
            {optOuts.length === 1 ? "1 opt-out handled" : `${optOuts.length} opt-outs handled`}
          </button>
          {showOptOuts ? (
            <ul className="reply-optouts">
              {optOuts.map((o) => (
                <li key={o.replyId} className="wrap">
                  <NameText text={o.personName} />
                  {o.company ? (
                    <>
                      , <NameText text={o.company} />
                    </>
                  ) : null}
                  {" · "}
                  {o.intent === "unsubscribe" ? "asked to stop" : "not interested"} at{" "}
                  {new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(Date.parse(o.at))}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {done ? <p className="reply-done wrap">{done}</p> : null}

      {undo ? (
        <div className="toast" role="group" aria-label="Action result">
          <span className="toast-message wrap">Closed without a reply.</span>
          <button
            type="button"
            className="btn"
            data-contract="REPLY.dont"
            onClick={() =>
              void act(async () => (await import("@/lib/replies/actions")).undoDontReply(db, ctx, { replyId: undo.replyId }), () => {
                setOpen(undo.replyId);
                setUndo(null);
              })
            }
          >
            Undo
          </button>
        </div>
      ) : null}

      {card && !readOnly ? (
        <ReplyCard
          key={card.replyId}
          card={card}
          nowMs={now}
          busy={busy}
          message={message}
          handlers={{
            onApprove: () =>
              void act(async () => {
                if (changedElsewhere.current.delete(card.replyId)) {
                  await reshow(card.replyId);
                  return { ok: false, message: "Review again" };
                }
                const { approveReply } = await import("@/lib/approval/reply");
                // The Owner's own click in this signed-in browser (GC-A1); the database checks it again.
                const r = await approveReply(db, { ...ctx, actorKind: "user", gesture: "click", session: { signedIn } }, { replyId: card.replyId, contentHash: card.contentHash, nowMs: nowMs() });
                if (r.ok) {
                  setDone(r.data ? `Reply approved. Sends ${r.data.sendsAtLabel}.` : "Reply approved.");
                  nextAfter(card.replyId);
                } else await reshow(card.replyId);
                return r;
              }),
            onSaveDraft: async (body) => {
              const { editReplyDraft } = await import("@/lib/replies/actions");
              const r = await editReplyDraft(db, ctx, { replyId: card.replyId, body });
              await reshow(card.replyId);
              return r.ok;
            },
            onDont: () =>
              void act(async () => (await import("@/lib/replies/actions")).dontReply(db, ctx, { replyId: card.replyId }), (ok) => {
                if (ok) {
                  setUndo({ replyId: card.replyId });
                  nextAfter(card.replyId);
                }
              }),
            onChangeIntent: (intent: ReplyIntent) =>
              void act(async () => {
                const r = await (await import("@/lib/replies/actions")).changeIntent(db, ctx, { replyId: card.replyId, intent }, await deps());
                await reshow(card.replyId);
                return r;
              }),
            onShowThread: async () => (await import("@/lib/replies/cards")).replyThread(db, card.replyId),
          }}
        />
      ) : null}

      {cards.length ? (
        <ul className="reply-list" aria-label="Replies waiting for you">
          {cards
            .filter((c) => c.replyId !== open)
            .map((c) => (
              <li key={c.replyId} className={emptyState ? "card reply-row wrap" : "wrap"}>
                <span className="reply-row-who">
                  <NameText text={c.person} />
                  {c.company ? (
                    <>
                      , <NameText text={c.company} />
                    </>
                  ) : null}
                </span>{" "}
                {emptyState ? (
                  <>
                    <span className="reply-row-meta">{c.intentLabel}</span>
                    <span className="reply-row-text">
                      <PlainText>{excerpt(c.message)}</PlainText>
                    </span>
                  </>
                ) : null}
                {readOnly ? (
                  <span className="muted">Content private</span>
                ) : (
                  <button type="button" className="btn" data-contract="REPLY.open" onClick={() => setOpen(c.replyId)}>
                    Review reply
                  </button>
                )}
              </li>
            ))}
        </ul>
      ) : null}
    </div>
  );
}

/** The first 160 characters of their message, on one line, for the Replies page list. */
function excerpt(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > 160 ? `${one.slice(0, 157)}…` : one;
}
