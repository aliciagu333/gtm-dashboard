"use client";

/**
 * Today's review deck (BP-08, F-S3-06/07). One mixed list sorted by recommendation; the deck is a
 * focusable region whose keys act only on the focused card (src/lib/queue/keys.ts). Verdicts go
 * through the action wrapper; the deck re-reads on every change notice, in this tab and others
 * (UI-04), and a card reviewed elsewhere says "Already reviewed" and acts on nothing (UI-52).
 * Nothing here sends. The card position is kept in the URL (?card=) so Back/Forward keep it (UI-07).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import type { DeckView, DeckCardView, SkipReason } from "@/lib/queue/deck";
import type { KeySettings } from "@/lib/queue/key-settings";
import { createShortcutHandler, DEFAULT_KEYS, type DeckAction } from "@/lib/queue/keys";
import { progressLine } from "@/lib/queue/progress";
import { NUDGE_TEXT } from "@/lib/queue/nudge";
import { QUEUE_NOTE, DECK_EMPTY, DECK_DONE } from "@/lib/queue/copy";
import { DeckCard } from "./DeckCard";
import type { ApprovalView } from "@/lib/approval/approve";
import { createApproveCard, type ApproveOutcome } from "@/lib/approval/card-state";
import { deckCounter, approvalMessage } from "@/lib/approval/feedback";
import { DeckSequence } from "./DeckSequence";
import { Button } from "@/components/ds/Button";
import { WhatChangedBadge } from "@/components/learning/LearningExtras";
import type { WhatChangedBadge as Badge } from "@/lib/proposals/changelog";
import type { DeckBrief } from "@/lib/queue/brief";

export interface ReviewDeckProps {
  db: Db;
  ws: string;
  ctx: ActionContext;
  nowMs: () => number;
  /** BP-09: the Google session approving needs (GC-A1); null = not signed in. */
  session?: { signedIn: boolean; email: string } | null;
  /** BP-09 e2e only: the approve call fails with this code (UI-16, CC-31). */
  approveFails?: string;
}

/** Called only from effects (after mount), so window exists. */
function cardFromUrl(): string | null {
  // Called only after mount (effects and handlers), never during render (UI-36).
  const loc = (globalThis as { location?: Location }).location;
  return loc ? new URL(loc.href).searchParams.get("card") : null;
}

function putCardInUrl(id: string | null): void {
  const u = new URL(window.location.href);
  if (id) u.searchParams.set("card", id);
  else u.searchParams.delete("card");
  window.history.replaceState(window.history.state, "", u.toString());
}

export function ReviewDeck({ db, ws, ctx, nowMs, session = null, approveFails }: ReviewDeckProps) {
  const [view, setView] = useState<DeckView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  // Deck position from the URL (UI-07), read after mount so the first render matches the static HTML.
  useEffect(() => {
    const fromUrl = cardFromUrl();
    if (fromUrl) setFocusId(fromUrl);
  }, []);
  const [asking, setAsking] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [keys, setKeys] = useState<KeySettings>({ enabled: true, keys: DEFAULT_KEYS });
  const [startTotal, setStartTotal] = useState<number | null>(null);
  const [seen, setSeen] = useState<string[]>([]);
  const regionRef = useRef<HTMLElement | null>(null);
  // BP-09: each card's approval view, the approve in flight, the toast and the approved count.
  const [approvals, setApprovals] = useState<Record<string, ApprovalView>>({});
  /** Cards whose approval view was read, also when there is none to show. */
  const [approvalsRead, setApprovalsRead] = useState<ReadonlySet<string>>(new Set());
  const [approving, setApproving] = useState<string | null>(null);
  const [cardMsg, setCardMsg] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<{ text: string; sequenceId: string } | null>(null);
  const [approvedCount, setApprovedCount] = useState(0);
  const approveCards = useRef(new Map<string, ReturnType<typeof createApproveCard>>());
  const viewRef = useRef<DeckView | null>(null);
  viewRef.current = view;
  const focusRef = useRef<string | null>(focusId);
  focusRef.current = focusId;

  // D262: one subscription for the deck's life. Re-subscribing whenever a card was first shown
  // dropped the last view, so a notice from another tab waited on a whole new deck read (over
  // 2 s in WebKit, UI-52). The watcher reads the shown cards through this ref instead.
  const seenRef = useRef<string[]>(seen);
  seenRef.current = seen;
  const watchRef = useRef<{ reread: () => void } | null>(null);
  useEffect(() => {
    watchRef.current?.reread();
  }, [seen]);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const [{ watchDeck }, { getKeySettings }] = await Promise.all([import("@/lib/queue/deck"), import("@/lib/queue/key-settings")]);
        if (cancelled) return;
        setKeys(await getKeySettings(db, ws));
        const w = watchDeck(db, ws, { nowMs: nowMs(), keepReviewed: () => seenRef.current }, (v) => {
          setView(v);
          setStartTotal((t) => t ?? v.cards.length);
        });
        stop = w;
        watchRef.current = w;
      } catch {
        setError("The review list couldn't load. Reload the page to try again.");
      }
    })();
    return () => {
      cancelled = true;
      watchRef.current = null;
      stop?.();
    };
  }, [db, ws, nowMs]);

  const cards: DeckCardView[] = useMemo(() => view?.cards ?? [], [view]);
  // BP-28 (F-S7-07): a draft written under an applied config version shows "What changed".
  const [badges, setBadges] = useState<Record<number, Badge | null>>({});
  const versionsKey = useMemo(
    () => [...new Set(cards.map((c) => c.configVersion).filter((v): v is number => v != null))].sort((a, b) => a - b).join(","),
    [cards],
  );
  useEffect(() => {
    if (!versionsKey) return;
    let cancelled = false;
    void (async () => {
      try {
        const { whatChangedBadge } = await import("@/lib/proposals/changelog");
        const st = await db.query<{ stage: string | null }>("select current_stage as stage from workspaces where id = $1", [ws]);
        const stage = st.rows[0]?.stage ?? "";
        const out: Record<number, Badge | null> = {};
        for (const v of versionsKey.split(",").map(Number)) out[v] = await whatChangedBadge(db, ws, { stage, configVersion: v });
        if (!cancelled) setBadges(out);
      } catch {
        // No badge is shown when the changelog can't be read; the draft itself is unaffected.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [db, ws, versionsKey]);
  // Edit-rate nudge (F-S3-13a): re-checked whenever the deck view changes.
  const [nudge, setNudge] = useState(false);
  useEffect(() => {
    if (!view) return;
    let cancelled = false;
    void (async () => {
      const { editRateNudge, nudgeSeenUntil, reviewRows } = await import("@/lib/queue/nudge");
      const now = nowMs();
      const [rows, seenUntilMs] = await Promise.all([reviewRows(db, ws, now - 21 * 86_400_000), nudgeSeenUntil(db, ws)]);
      if (!cancelled) setNudge(editRateNudge(rows, { nowMs: now, seenUntilMs }).show);
    })().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [view, db, ws, nowMs]);
  const dismiss = useCallback(async () => {
    const { dismissNudge } = await import("@/lib/queue/nudge");
    const r = await dismissNudge(db, ctx, { nowMs: nowMs() });
    if (r.ok) setNudge(false);
    else setStatus(r.message ?? "That didn't save. Try again.");
  }, [db, ctx, nowMs]);
  useEffect(() => {
    if (!cards.length) return;
    const ids = cards.map((c) => c.id);
    if (ids.some((id) => !seen.includes(id))) setSeen((s) => [...new Set([...s, ...ids])]);
  }, [cards, seen]);

  // Cards reviewed elsewhere stay visible with "Already reviewed" (UI-52) until the founder moves on.
  const reviewed = useMemo(() => new Set(view?.reviewedIds ?? []), [view]);
  const shown: DeckCardView[] = useMemo(() => {
    const ghosts = seen
      .filter((id) => reviewed.has(id) && !cards.some((c) => c.id === id) && id === focusId)
      .map((id) => ({ id, version: 0, kind: "draft" as const, accountId: "", title: "", domain: "", tier: null, recommendation: 0, statusWords: "", stepIds: [], later: false, configVersion: null }));
    return [...ghosts, ...cards];
  }, [cards, seen, reviewed, focusId]);

  // D244: each card's brief (fit, decision, person, reasons), read once per account and sequence.
  const [briefs, setBriefs] = useState<Record<string, DeckBrief | null>>({});
  /** The card under the pointer: its details are read next, so its buttons don't keep anyone waiting. */
  const [nearId, setNearId] = useState<string | null>(null);
  const briefKey = shown.map((c) => `${c.id}:${c.accountId}`).join(",");
  useEffect(() => {
    let off = false;
    // The focused card first, then the rest after a pause, one at a time: the brief reads are
    // heavier than the deck's own list, and another tab's change must still refresh the deck
    // within UI-52's 2 s (WebKit bp-09, D247).
    const rank = (id: string) => (id === nearId ? 2 : id === focusId ? 1 : 0);
    const todo = shown
      .filter((c) => c.accountId && !(c.id in briefs))
      .sort((x, y) => rank(y.id) - rank(x.id));
    if (!todo.length) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const pause = (ms: number) => new Promise<void>((r) => (timer = setTimeout(r, ms)));
    void (async () => {
      const { readDeckBrief } = await import("@/lib/queue/brief");
      for (const [i, c] of todo.entries()) {
        if (i > 0 || !rank(c.id)) await pause(1500);
        if (off) return;
        const b = await readDeckBrief(db, ws, c.accountId, c.id).catch(() => null);
        if (off) return;
        setBriefs((prev) => ({ ...prev, [c.id]: b }));
      }
    })();
    return () => {
      off = true;
      if (timer) clearTimeout(timer);
    };
  }, [briefKey, db, ws, focusId, nearId]);

  useEffect(() => {
    let live = true;
    const read = (id: string) => live && setApprovalsRead((prev) => (prev.has(id) ? prev : new Set([...prev, id])));
    void (async () => {
      const { getApprovalView } = await import("@/lib/approval/approve");
      // The card in front first; each card is ready as soon as its own view is read (D278).
      for (const c of [...cards].sort((x, y) => Number(y.id === focusRef.current) - Number(x.id === focusRef.current))) {
        // Null: gone since the deck read; the next notice drops it.
        const v = await getApprovalView(db, ws, c.id, { role: ctx.role }).catch(() => null);
        if (!live) return;
        setApprovals((prev) => {
          const { [c.id]: _old, ...rest } = prev;
          return v ? { ...rest, [c.id]: v } : rest;
        });
        read(c.id);
      }
    })().catch(() => cards.forEach((c) => read(c.id)));
    return () => {
      live = false;
    };
  }, [cards, db, ws, ctx.role]);

  const focused = shown.find((c) => c.id === focusId) ?? cards[0] ?? null;
  useEffect(() => {
    if (focused && focused.id !== focusId) setFocusId(focused.id);
  }, [focused, focusId]);
  useEffect(() => {
    if (focused) putCardInUrl(focused.id);
  }, [focused]);

  const move = useCallback((d: 1 | -1) => {
    const list = viewRef.current?.cards ?? [];
    const i = list.findIndex((c) => c.id === focusRef.current);
    const next = list[Math.min(list.length - 1, Math.max(0, i + d))];
    if (next) setFocusId(next.id);
  }, []);

  const afterVerdict = useCallback((id: string) => {
    const list = viewRef.current?.cards ?? [];
    const i = list.findIndex((c) => c.id === id);
    const next = list[i + 1] ?? list[i - 1] ?? null;
    setFocusId(next?.id ?? null);
    requestAnimationFrame(() => (document.querySelector(`[data-item-id='${next?.id ?? ""}'] h3`) as HTMLElement | null)?.focus());
  }, []);

  const approve = useCallback(
    async (card: { id: string; version: number }, gesture: "click" | "key") => {
      let view: ApprovalView | undefined = approvals[card.id];
      if (!view) {
        // A key pressed before the card's approval view loaded: read it now rather than refuse.
        const { getApprovalView } = await import("@/lib/approval/approve");
        view = await getApprovalView(db, ws, card.id, { role: ctx.role }).catch(() => undefined);
      }
      if (!view?.approveEnabled) {
        setCardMsg((m) => ({ ...m, [card.id]: view?.disabledReason ?? approvalMessage("not_ready") }));
        return;
      }
      let ac = approveCards.current.get(`${card.id}:${card.version}`);
      if (!ac) {
        ac = createApproveCard({
          approve: async (): Promise<ApproveOutcome> => {
            if (approveFails) return { ok: false, code: approveFails, message: approvalMessage(approveFails) };
            const { approveSequence } = await import("@/lib/approval/approve");
            return approveSequence(db, { ...ctx, actorKind: "user", gesture, session }, { sequenceId: card.id, version: card.version, nowMs: nowMs() });
          },
          onChange: (st) => {
            setApproving(st.status === "approving" ? card.id : null);
            if (st.status === "pending" && st.message) setCardMsg((m) => ({ ...m, [card.id]: st.message! }));
            if (st.status === "approved") {
              // Only the worker's typed ok result reaches here (UI-16): the toast names day, time and person.
              setToast({ text: (st.message ?? "Approved.").replace(/\s*Undo$/, ""), sequenceId: card.id });
              setApprovedCount((n) => n + 1);
              afterVerdict(card.id);
            }
          },
        });
        approveCards.current.set(`${card.id}:${card.version}`, ac);
      }
      await ac.press();
      // A refused or failed press can be tried again (a new card state next time).
      if (ac.state.status === "pending") approveCards.current.delete(`${card.id}:${card.version}`);
    },
    [approvals, approveFails, db, ws, ctx, session, nowMs, afterVerdict],
  );

  const undo = useCallback(
    async (sequenceId: string) => {
      const { undoApproval } = await import("@/lib/approval/approve");
      const r = await undoApproval(db, { ...ctx, actorKind: "user", gesture: "click", session }, { sequenceId, nowMs: nowMs() });
      setToast(null);
      if (r.ok) {
        setApprovedCount((n) => Math.max(0, n - 1));
        setStatus("Back to Needs review.");
        setFocusId(sequenceId);
      } else setStatus(r.message);
    },
    [db, ctx, session, nowMs],
  );

  const openEvidence = useCallback(
    async (card: { id: string }) => {
      const { markEvidenceOpened, getApprovalView } = await import("@/lib/approval/approve");
      const r = await markEvidenceOpened(db, ctx, { sequenceId: card.id });
      if (!r.ok) {
        setCardMsg((m) => ({ ...m, [card.id]: r.message }));
        return;
      }
      const v = await getApprovalView(db, ws, card.id, { role: ctx.role });
      setApprovals((a) => ({ ...a, [card.id]: v }));
    },
    [db, ws, ctx],
  );


  const verdict = useCallback(
    async (card: { id: string; version: number }, v: "skip" | "later", reason?: SkipReason) => {
      if (reviewed.has(card.id)) {
        setStatus("Already reviewed");
        return;
      }
      const { recordVerdict } = await import("@/lib/queue/deck");
      const r = await recordVerdict(db, ctx, { itemId: card.id, version: card.version, verdict: v, reason });
      if (!r.ok) {
        setStatus(r.message);
        return;
      }
      setAsking(null);
      afterVerdict(card.id);
    },
    [db, ctx, reviewed, afterVerdict],
  );

  const act = useCallback(
    async (a: DeckAction, card: { id: string; version: number }) => {
      if (a === "next") return move(1);
      if (a === "prev") return move(-1);
      if (a === "later") return verdict(card, "later");
      if (a === "skip") {
        setAsking(card.id);
        return;
      }
      if (a === "edit") {
        setEditing(card.id);
        setOpened(card.id);
        return;
      }
      if (a === "approve") return approve(card, "key");
    },
    [move, verdict, approve],
  );

  const handler = useMemo(
    () =>
      createShortcutHandler({
        settings: () => keys,
        focusedCard: () => {
          const c = (viewRef.current?.cards ?? []).find((x) => x.id === focusRef.current) ?? (viewRef.current?.cards ?? [])[0];
          return c ? { id: c.id, version: c.version } : null;
        },
        dialogOpen: () => !!document.querySelector("dialog[open], [role='dialog']"),
        act,
      }),
    [keys, act],
  );

  if (error) return <p role="alert">{error}</p>;
  if (!view) return <p aria-busy="true">Loading your review list…</p>;

  // A "later" card stays in the peek but already counts as reviewed: count it once.
  const total = Math.max(startTotal ?? 0, cards.filter((c) => !c.later).length + view.reviewedToday);
  return (
    <section
      aria-labelledby="deck-h"
      tabIndex={0}
      ref={regionRef}
      className="deck"
      onKeyDown={(e) => {
        // Only the person's own key presses act (A approves); a script-dispatched key is ignored (GC-A1).
        if (!e.nativeEvent.isTrusted) return;
        handler(e.nativeEvent as unknown as Parameters<typeof handler>[0]);
      }}
    >
      <div className="sh">
        <h2 id="deck-h">Review accounts</h2>
        {total > 0 ? (
          <p className="eyebrow" aria-live="polite">
            {progressLine(Math.min(view.reviewedToday, total), total)}
          </p>
        ) : null}
      </div>
      <p className="note wrap" role="note">
        {QUEUE_NOTE}
      </p>
      {approvedCount > 0 && total > 0 ? (
        <p aria-live="polite">{deckCounter({ position: Math.min(total, total - cards.length + 1), total, approved: approvedCount })}</p>
      ) : null}
      {toast ? (
        <div role="status" className="toast">
          <span className="toast-message wrap">{toast.text}</span>{" "}
          <Button contract="DECK.undo" onClick={() => void undo(toast.sequenceId)}>
            Undo
          </Button>
        </div>
      ) : status ? (
        <p role="status">{status}</p>
      ) : null}
      {nudge ? (
        <div className="note wrap" role="note">
          <p>{NUDGE_TEXT}</p>
          <Button contract="QUEUE.nudge.ok" onClick={() => void dismiss()}>
            Got it
          </Button>
        </div>
      ) : null}
      {shown.length > 1 ? (
        <div className="deck-card-actions">
          <Button contract="DECK.prev" onClick={() => void move(-1)}>
            {keys.enabled ? `Previous (${keys.keys.prev.toUpperCase()})` : "Previous"}
          </Button>
          <Button contract="DECK.next" onClick={() => void move(1)}>
            {keys.enabled ? `Next (${keys.keys.next.toUpperCase()})` : "Next"}
          </Button>
        </div>
      ) : null}
      {shown.length === 0 ? <p className="empty-status">{total > 0 ? DECK_DONE : DECK_EMPTY}</p> : null}
      <div className="deck-stack">
        {shown.map((c) => (
          <DeckCard
            key={c.id}
            card={c}
            focused={c.id === focused?.id}
            brief={briefs[c.id]}
            settling={!!c.accountId && !(c.id in briefs && approvalsRead.has(c.id))}
            onNear={() => setNearId(c.id)}
            reviewed={reviewed.has(c.id)}
            askingReason={asking === c.id}
            keyHints={keys.enabled ? { edit: keys.keys.edit, skip: keys.keys.skip, later: keys.keys.later } : null}
            onSkip={() => setAsking(c.id)}
            onLater={() => void verdict(c, "later")}
            onEdit={() => {
              setEditing(c.id);
              setOpened(c.id);
            }}
            onSequence={() => setOpened((o) => (o === c.id ? null : c.id))}
            onReason={(r) => void verdict(c, "skip", r)}
            onCancelReason={() => setAsking(null)}
            approval={
              approvals[c.id]
                ? {
                    enabled: approvals[c.id].approveEnabled,
                    reason: approvals[c.id].disabledReason,
                    unusual: approvals[c.id].unusualLabels,
                    evidenceOpened: approvals[c.id].evidenceOpened,
                    approving: approving === c.id,
                    message: cardMsg[c.id] ?? null,
                  }
                : undefined
            }
            onApprove={() => void approve(c, "click")}
            onOpenEvidence={() => void openEvidence(c)}
          >
            {c.configVersion != null ? <WhatChangedBadge badge={badges[c.configVersion] ?? null} /> : null}
            {opened === c.id && c.accountId ? <DeckSequence db={db} ctx={ctx} accountId={c.accountId} editing={editing === c.id} /> : null}
          </DeckCard>
        ))}
      </div>
      {editing ? (
        <Button contract="DECK.edit.done" onClick={() => setEditing(null)}>
          Done editing
        </Button>
      ) : null}
    </section>
  );
}
