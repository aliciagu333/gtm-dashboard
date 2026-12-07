"use client";

/**
 * Loads one account page from the browser database and wires the Owner's card actions
 * (CARD.wrong and its Undo go through the action wrapper). Shown by GtmApp at /accounts/view.
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import { nowMs } from "@/lib/clock";
import type { AccountPageView } from "@/lib/accounts/page";
import type { E2EConfig } from "@/lib/app/fakes-bridge";
import type { DohTransport } from "@/lib/mail/dns";
import { StatusLine } from "../ds/StatusLine";
import { AccountPage, EMAIL_WORDS } from "./AccountPage";

let seq = 0;
const idem = (label: string) => `${label}-${++seq}-${Math.random().toString(36).slice(2, 10)}`;

/** The real DNS-over-HTTPS call (Google's public JSON resolver; allowed by connect-src). */
const browserDoh: DohTransport = async (url) => {
  const r = await fetch(url, { headers: { accept: "application/dns-json" } });
  return { status: r.status, body: await r.json().catch(() => null) };
};

export function AccountScreen({
  ready,
  getDb,
  getWs,
  getE2E = () => null,
  accountId,
}: {
  ready: boolean;
  getDb: () => Db | null;
  getWs: () => string | null;
  /** The e2e config (window.__GTM_E2E__, never in production): routes DNS and the contact finder to fakes. */
  getE2E?: () => E2EConfig | null;
  accountId: string | null;
}) {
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

  const verifier = async () => {
    const cfg = getE2E();
    const { createEmailVerifier } = await import("@/lib/verify/email");
    const doh = cfg ? (await import("@/lib/app/account-e2e")).fakeDohTransport(cfg.dohDown) : browserDoh;
    return createEmailVerifier({ doh });
  };

  const personAct = async (kind: "verify" | "confirm" | "region", personId: string, region?: string) => {
    const db = getDb();
    const ws = getWs();
    if (!db || !ws) return;
    setBusy(true);
    try {
      const m = await import("@/lib/people/actions");
      const ctx = { role: "owner" as const, ws, actorId: null };
      if (kind === "verify") {
        const r = await m.verifyPersonEmail(db, ctx, await verifier(), { personId, idempotencyId: idem("verify") });
        setStatus(r.ok && r.data ? `Checked: ${EMAIL_WORDS[r.data.status] ?? r.data.status}. ${r.data.check.reason}.` : r.ok ? null : r.message);
      } else if (kind === "confirm") {
        const r = await m.confirmPersonEmail(db, ctx, { personId, idempotencyId: idem("confirm") });
        setStatus(r.ok ? "Confirmed by you. This address can now be used." : r.message);
      } else {
        const r = await m.setPersonRegion(db, ctx, { personId, region: region ?? "unknown", idempotencyId: idem("region") });
        setStatus(r.ok ? "Region saved." : r.message);
      }
      await load();
    } finally {
      setBusy(false);
    }
  };

  // PERSON.find_more needs the contact finder's research client; until the app wires the real
  // one, only the e2e fake provides it (so the button is shown only then).
  const findMoreAvailable = !!getE2E();
  const onFindMore = async () => {
    const db = getDb();
    const ws = getWs();
    const cfg = getE2E();
    if (!db || !ws || !cfg || !accountId) return;
    setBusy(true);
    try {
      const [{ findAnotherContact }, e2e] = await Promise.all([import("@/lib/agents/contact-finder"), import("@/lib/app/account-e2e")]);
      const deps = e2e.fakeContactFinderDeps(db, ws, cfg, await verifier());
      const r = await findAnotherContact(db, { role: "owner", ws, actorId: null }, deps, { accountId, nowMs: nowMs(), idempotencyId: idem("find") });
      setStatus(r.message);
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
  if (missing) return <p className="wrap">We couldn&apos;t find this account. It may have been removed.</p>;
  if (!ready || !view) return <StatusLine message="Loading the account…" />;
  return (
    <AccountPage
      view={view}
      busy={busy}
      status={status}
      handlers={{
        onWrong: (id) => void act("wrong", id),
        onUndo: (id) => void act("undo", id),
        onLineage,
        onVerify: (id) => void personAct("verify", id),
        onConfirm: (id) => void personAct("confirm", id),
        onRegion: (id, region) => void personAct("region", id, region),
        onFindMore: findMoreAvailable ? () => void onFindMore() : undefined,
      }}
    />
  );
}
