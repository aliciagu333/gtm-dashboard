"use client";

/**
 * Loads one account page from the browser database and wires the Owner's card actions
 * (CARD.wrong and its Undo go through the action wrapper). Shown by GtmApp at /accounts/view.
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { AccountPageView } from "@/lib/accounts/page";
import { StatusLine } from "../ds/StatusLine";
import { AccountPage } from "./AccountPage";

let seq = 0;
const idem = (label: string) => `${label}-${++seq}-${Math.random().toString(36).slice(2, 10)}`;

export function AccountScreen({ ready, getDb, getWs, accountId }: { ready: boolean; getDb: () => Db | null; getWs: () => string | null; accountId: string | null }) {
  const [view, setView] = useState<AccountPageView | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getDb();
    const ws = getWs();
    if (!db || !ws || !accountId) return;
    const { readAccountPage } = await import("@/lib/accounts/page");
    try {
      setView(await readAccountPage(db, ws, accountId));
      setMissing(false);
    } catch {
      setMissing(true);
    }
  }, [getDb, getWs, accountId]);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  const act = async (kind: "wrong" | "undo", cardId: string) => {
    const db = getDb();
    const ws = getWs();
    if (!db || !ws) return;
    setBusy(true);
    try {
      const m = await import("@/lib/evidence/cards");
      const ctx = { role: "owner" as const, ws, actorId: null };
      const r =
        kind === "wrong"
          ? await m.flagCardWrong(db, ctx, { claimId: cardId, idempotencyId: idem("wrong") })
          : await m.undoCardWrong(db, ctx, { claimId: cardId, idempotencyId: idem("undo") });
      setStatus(r.ok ? (kind === "wrong" ? "Marked wrong. The account was checked again." : "Undone. The fact is back.") : r.message);
      await load();
    } finally {
      setBusy(false);
    }
  };

  const onLineage = async (personId: string) => {
    const db = getDb();
    const ws = getWs();
    const { personLineage } = await import("@/lib/accounts/lineage");
    if (!db || !ws) return { sources: [], messages: [], emptyMessages: "No messages yet" };
    return personLineage(db, ws, personId);
  };

  if (!accountId) return <p className="wrap">Pick an account from the Accounts list to see it here.</p>;
  if (missing) return <p className="wrap">We couldn&apos;t find that account. It may have been removed.</p>;
  if (!ready || !view) return <StatusLine message="Loading the account…" />;
  return (
    <AccountPage
      view={view}
      busy={busy}
      status={status}
      handlers={{ onWrong: (id) => void act("wrong", id), onUndo: (id) => void act("undo", id), onLineage }}
    />
  );
}
