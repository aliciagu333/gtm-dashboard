"use client";

/**
 * BP-25 Snooze and Follow on the account page (F-S2-10, F-S2-15, D582). Snooze: until a new signal
 * or until a date, offered only before approval. Follow: now (in-app + browser while open) or in
 * the daily digest; never an email.
 */
import { useCallback, useEffect, useId, useState } from "react";
import type { Db } from "@/lib/db/open";
import { Button } from "../ds/Button";

interface State {
  status: string;
  snoozedUntil: string | null;
  snoozeSignal: boolean;
  follow: "now" | "digest" | null;
}

const SNOOZABLE = new Set(["universe", "watch", "queued", "awaiting_owner"]);
const owner = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
const key = (label: string) => `${label}:${crypto.randomUUID()}`;
const DAY_FMT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const dayText = (iso: string) => DAY_FMT.format(Date.parse(iso));

export function SnoozeFollow({ db, ws, accountId, nowMs }: { db: Db; ws: string; accountId: string; nowMs: () => number }) {
  const [s, setS] = useState<State | null>(null);
  const [snoozeOpen, setSnoozeOpen] = useState(false);
  const [followOpen, setFollowOpen] = useState(false);
  const [mode, setMode] = useState<"signal" | "date">("signal");
  const [date, setDate] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const id = useId();

  const load = useCallback(async () => {
    const r = await db.query<{ status: string; until: string | null; sig: boolean; timing: "now" | "digest" | null }>(
      `select a.status, a.snoozed_until::text as until, a.snooze_signal as sig, f.timing
         from accounts a left join account_follows f on f.account_id = a.id
        where a.id::text = $1 and a.workspace_id = $2`,
      [accountId, ws],
    );
    const row = r.rows[0];
    setS(row ? { status: row.status, snoozedUntil: row.until, snoozeSignal: row.sig, follow: row.timing } : null);
  }, [db, ws, accountId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!s) return null;
  const snoozed = s.snoozeSignal || !!s.snoozedUntil;

  async function onSnooze() {
    setErr(null);
    if (mode === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setErr("Pick a date.");
      return;
    }
    const { snoozeAccount } = await import("@/lib/accounts/snooze");
    const r = await snoozeAccount(db, owner(ws), {
      accountId,
      until: mode === "signal" ? "signal" : { date: `${date}T00:00:00.000Z` },
      idempotencyId: key("snooze"),
      nowMs: nowMs(),
    });
    if (!r.ok) {
      setErr(r.message);
      return;
    }
    setSnoozeOpen(false);
    setMsg(r.data?.message ?? null);
    await load();
  }

  async function onUnsnooze() {
    const { bringBackNow } = await import("@/lib/accounts/snooze");
    const r = await bringBackNow(db, owner(ws), { accountId, idempotencyId: key("unsnooze") });
    setMsg(r.ok ? "Back in your list" : r.message);
    await load();
  }

  async function onFollow(timing: "now" | "digest") {
    const { followAccount } = await import("@/lib/accounts/follow");
    const r = await followAccount(db, owner(ws), { accountId, timing, idempotencyId: key("follow") });
    setFollowOpen(false);
    setMsg(r.ok ? (timing === "now" ? "Following: new signals show here as they arrive" : "Following: new signals go in your daily digest") : r.message);
    await load();
  }

  async function onUnfollow() {
    const { stopFollowing } = await import("@/lib/accounts/follow");
    const r = await stopFollowing(db, owner(ws), { accountId, idempotencyId: key("unfollow") });
    setMsg(r.ok ? "Not following" : r.message);
    await load();
  }

  return (
    <section aria-labelledby={`${id}-h`}>
      <h2 id={`${id}-h`}>Snooze and follow</h2>
      {snoozed ? (
        <p className="wrap">
          {s.snoozeSignal ? "Snoozed until a new signal" : `Snoozed until ${dayText(s.snoozedUntil!)}`}
        </p>
      ) : null}
      <div className="stack">
        {snoozed ? (
          <Button contract="ACCT.unsnooze" onClick={() => void onUnsnooze()}>
            Bring back now
          </Button>
        ) : SNOOZABLE.has(s.status) ? (
          <Button contract="ACCT.snooze" ariaExpanded={snoozeOpen} onClick={() => setSnoozeOpen((v) => !v)}>
            Snooze
          </Button>
        ) : null}
        {s.follow ? (
          <Button contract="ACCT.unfollow" onClick={() => void onUnfollow()}>
            Stop following
          </Button>
        ) : (
          <Button contract="ACCT.follow" ariaExpanded={followOpen} onClick={() => setFollowOpen((v) => !v)}>
            Follow
          </Button>
        )}
      </div>
      {snoozeOpen ? (
        <fieldset>
          <legend>Snooze this account</legend>
          <label>
            <input type="radio" name={`${id}-mode`} checked={mode === "signal"} onChange={() => setMode("signal")} /> Until a new signal
          </label>
          <label>
            <input type="radio" name={`${id}-mode`} checked={mode === "date"} onChange={() => setMode("date")} /> Until a date
          </label>
          {mode === "date" ? (
            <>
              <label htmlFor={`${id}-date`}>Date</label>
              <input
                id={`${id}-date`}
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                aria-invalid={err ? true : undefined}
                aria-describedby={err ? `${id}-err` : undefined}
              />
            </>
          ) : null}
          {err ? (
            <p id={`${id}-err`} className="field-error" role="alert">
              {err}
            </p>
          ) : null}
          <Button contract="ACCT.snooze.confirm" primary onClick={() => void onSnooze()}>
            Snooze
          </Button>
        </fieldset>
      ) : null}
      {followOpen ? (
        <fieldset>
          <legend>When should new signals reach you?</legend>
          <label>
            <input type="radio" name={`${id}-follow`} onChange={() => void onFollow("now")} /> Right away, while the app is open
          </label>
          <label>
            <input type="radio" name={`${id}-follow`} onChange={() => void onFollow("digest")} /> In my daily digest
          </label>
        </fieldset>
      ) : null}
      {msg ? (
        <p role="status" className="notice wrap">
          {msg}
        </p>
      ) : null}
    </section>
  );
}
