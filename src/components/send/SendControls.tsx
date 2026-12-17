"use client";

/**
 * Today's sending card (BP-12b; F-S4-03, F-S4-10, GC-I2, UI-54). The status strip ("6 of 15
 * sends today · Next send 10:40", Paused, or the operator's stop), "Pause sending" / "Resume
 * sending", "What sends next" with blocked items and their reasons, and the send confirmation
 * with Undo until the first send. On a device without the sending lock, Pause writes the Drive
 * pause file for the sending device (D460). Reads the primary database on every refresh; it
 * never shows "Sending" while paused. Contracts: SEND.pause.workspace, SEND.resume.workspace,
 * SEND.pause.crossdevice, SEND.next.view, SEND.undo, KILL.operator.
 */
import { useCallback, useEffect, useState } from "react";
import type { Db } from "@/lib/db/open";
import type { OperatorCheck } from "@/lib/ops/operator-status";
import type { DriveTransport } from "@/lib/backup/drive";
import { Button } from "@/components/ds/Button";
import { PauseConfirm } from "./PauseConfirm";
import { trackUiAction } from "@/lib/app/ui-pending";

const NOT_READY = "Still opening your data. Try again in a moment.";

export interface SendControlsProps {
  getDb: () => Db | null;
  getWs: () => string;
  nowMs: () => number;
  /** The latest operator-flag check (GC-I2); null = not read yet (fails closed: stopped). */
  getOperator: () => OperatorCheck | null;
  /** This browser's device id: another device holding the sending lock makes Pause cross-device. */
  deviceId: string;
  getDrive: () => DriveTransport | null;
  /** The Google session Undo needs (BP-09 GC-A1); null = not signed in, so Undo is refused. */
  getSession?: () => { signedIn: boolean; email: string } | null;
  /** Sequence just approved: show its confirmation with Undo. */
  confirmSequenceId?: string | null;
  /** How often to re-read the database (pause takes effect within a minute everywhere). */
  refreshMs?: number;
  /** Any value that changes when the sending state was re-read (e.g. the first operator check): re-reads at once. */
  refreshKey?: unknown;
}

interface View {
  state: "sending" | "paused" | "stopped" | "idle";
  text: string;
  next: Array<{ stepId: string; atMs: number; person: string; email: string | null; mailbox: string; when: string }>;
  blocked: Array<{ stepId: string; reason: string; person: string }>;
  confirmation: string | null;
}

const ctxOf = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
const key = (k: string) => `${k}:${globalThis.crypto.randomUUID()}`;

export function SendControls({ getDb, getWs, nowMs, getOperator, deviceId, getDrive, getSession = () => null, confirmSequenceId, refreshMs = 15_000, refreshKey }: SendControlsProps) {
  const [view, setView] = useState<View | null>(null);
  const [holderName, setHolderName] = useState<string | null>(null);
  const [showNext, setShowNext] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [undone, setUndone] = useState(false);

  const refresh = useCallback(async () => {
    const db = getDb();
    if (!db) return;
    // D463: sequences come from BP-07; until its tables exist there is nothing to schedule or show.
    const built = await db.query<{ t: string | null }>("select to_regclass('public.sequence_steps')::text as t");
    if (!built.rows[0]?.t) return;
    const c = await import("@/lib/send/controls");
    const ws = getWs();
    const strip = await c.statusStrip(db, { ws, nowMs: nowMs(), operator: getOperator() });
    const holder = await db.query<{ device_id: string; name: string }>("select device_id, name from devices where holds_send_lock order by last_seen desc limit 1");
    setHolderName(holder.rows.length && holder.rows[0].device_id !== deviceId ? holder.rows[0].name : null);
    const n = await c.whatSendsNext(db, { ws, nowMs: nowMs(), limit: 10 });
    let confirmation: string | null = null;
    if (confirmSequenceId && !undone) {
      try {
        confirmation = (await c.sendConfirmation(db, { sequenceId: confirmSequenceId, nowMs: nowMs() })).text;
      } catch {
        confirmation = null;
      }
    }
    setView({ state: strip.state, text: strip.text, next: n.next, blocked: n.blocked, confirmation });
  }, [getDb, getWs, nowMs, getOperator, deviceId, confirmSequenceId, undone]);

  useEffect(() => {
    void refresh().catch(() => undefined);
    const t = setInterval(() => void refresh().catch(() => undefined), refreshMs);
    return () => clearInterval(t);
  }, [refresh, refreshMs, refreshKey]);

  const onPause = async () => {
    const db = getDb();
    // D241 (#171): never a silent no-op; say so if the database isn't open yet.
    if (!db) return setMessage(NOT_READY);
    setBusy(true);
    try {
      if (holderName) {
        const drive = getDrive();
        const { pauseFromOtherDevice, PAUSE_FILE_MESSAGES } = await import("@/lib/send/pause-file");
        const r = drive
          ? await pauseFromOtherDevice(db, ctxOf(getWs()), { drive, holderName, scope: "workspace", idempotencyId: key("send.pause.x"), nowMs: nowMs() })
          : { ok: false as const, message: PAUSE_FILE_MESSAGES.driveDown(holderName) };
        setMessage(r.ok ? (r.data?.message ?? null) : r.message);
      } else {
        const { pauseWorkspace } = await import("@/lib/send/controls");
        const r = await pauseWorkspace(db, ctxOf(getWs()), { idempotencyId: key("send.pause"), nowMs: nowMs() });
        setMessage(r.ok ? null : r.message);
      }
      setConfirmOpen(false);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const onResume = async () => {
    const db = getDb();
    // D241 (#171): never a silent no-op; say so if the database isn't open yet.
    if (!db) return setMessage(NOT_READY);
    setBusy(true);
    try {
      const { resumeWorkspace } = await import("@/lib/send/controls");
      const r = await resumeWorkspace(db, ctxOf(getWs()), { idempotencyId: key("send.resume"), nowMs: nowMs() });
      setMessage(r.ok ? null : r.message);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const onUndo = async () => {
    const db = getDb();
    if (!confirmSequenceId) return;
    if (!db) return setMessage(NOT_READY);
    setBusy(true);
    try {
      const { undoSend } = await import("@/lib/send/controls");
      const r = await undoSend(db, { ...ctxOf(getWs()), actorKind: "user", gesture: "click", session: getSession() }, { sequenceId: confirmSequenceId, idempotencyId: key("send.undo"), nowMs: nowMs() });
      if (r.ok) {
        setUndone(true);
        setMessage("Undone — the account is back in your queue.");
      } else setMessage(r.message);
      await refresh();
    } catch {
      setMessage("Undo didn't go through. Try again in a minute.");
    } finally {
      setBusy(false);
    }
  };

  if (!view) return null;
  const stopped = view.state === "stopped";
  const paused = view.state === "paused";
  return (
    <section aria-labelledby="send-h" className="card">
      <h2 id="send-h">Sending</h2>
      {stopped ? (
        <p role="status" className="notice" data-contract="KILL.operator">
          {view.text}
        </p>
      ) : (
        <div className="send-strip">
          {paused ? <h3>Sending paused</h3> : null}
          <p role={paused ? "status" : undefined} className="wrap">
            {view.text}
          </p>
          <div className="action-row">
            {paused ? (
              <Button contract="SEND.resume.workspace" onClick={() => void trackUiAction(onResume())} disabled={busy}>
                Resume sending
              </Button>
            ) : (
              <Button contract={holderName ? "SEND.pause.crossdevice" : "SEND.pause.workspace"} onClick={() => setConfirmOpen(true)} disabled={busy}>
                Pause sending
              </Button>
            )}
            <Button contract="SEND.next.view" onClick={() => setShowNext((v) => !v)} ariaExpanded={showNext} ariaControls="send-next">
              What sends next
            </Button>
          </div>
        </div>
      )}
      {view.confirmation ? (
        <div className="send-strip">
          <p className="wrap">{view.confirmation}</p>
          <Button contract="SEND.undo" onClick={() => void trackUiAction(onUndo())} disabled={busy}>
            Undo
          </Button>
        </div>
      ) : null}
      {message && message !== view.text ? (
        <p role="alert" className="wrap">
          {message}
        </p>
      ) : null}
      {showNext ? (
        <div id="send-next">
          {view.next.length === 0 ? <p className="empty-status">Nothing scheduled</p> : null}
          {view.next.length ? (
            <ol className="send-next" aria-label="Next sends">
              {view.next.map((n) => (
                <li key={n.stepId}>
                  {n.when} · {n.person}
                  {n.email ? ` (${n.email})` : ""} · from {n.mailbox}
                </li>
              ))}
            </ol>
          ) : null}
          {view.blocked.length ? (
            <ul className="send-next" aria-label="Waiting">
              {view.blocked.map((b) => (
                <li key={b.stepId}>
                  {b.person}: {b.reason}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <PauseConfirm
        open={confirmOpen}
        scope="workspace"
        holderName={holderName}
        busy={busy}
        contract={holderName ? "SEND.pause.crossdevice" : "SEND.pause.workspace"}
        onConfirm={() => void trackUiAction(onPause())}
        onCancel={() => setConfirmOpen(false)}
      />
    </section>
  );
}
