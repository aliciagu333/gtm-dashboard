// BP-15 test support (D145, D504): the ONE seam between BP-15's committed tests and modules of
// prompts that build in parallel and are not on main yet. They are loaded at run time by path so
// this file (and the tests importing it) typecheck before they merge; the tests that need them are
// listed in tests/ci-exclusions.json `needsProvider` and run on main once their provider passes.
// If a real signature differs, adapt it HERE, never in an assertion (D140).
//   BP-11  src/lib/compliance/optout.ts  detectOptOut({ subject, body }) -> { optOut, ... }
//   BP-12a src/lib/send/can-send.ts      the one send gate (contract src/lib/contracts/send-gate.ts:
//          SendGate.canSend(ws, { stepId })). The tests-ahead guessed canSend(db, { kind: "reply",
//          replyId }, { nowMs }); this seam maps it onto whichever shape BP-12a exports.
import type { Db } from "./db";
import type { GateDecision } from "../../src/lib/contracts/send-gate";

const SRC = new URL("../../src/lib/", import.meta.url);
async function later<T>(rel: string): Promise<T> {
  return (await import(/* @vite-ignore */ new URL(rel, SRC).href)) as T;
}

interface OptOutMod {
  detectOptOut(m: { subject: string; body: string }): { optOut: boolean };
}

/** BP-11's code opt-out net, synchronous in the tests, so it is loaded when this module loads. */
const optOutMod: OptOutMod | null = await later<OptOutMod>("compliance/optout.ts").catch(() => null);
export function detectOptOut(m: { subject: string; body: string }): { optOut: boolean } {
  if (!optOutMod) throw new Error("BP-11's src/lib/compliance/optout.ts is not merged yet (needsProvider BP-11)");
  return optOutMod.detectOptOut(m);
}

type GateLike = { ok: true } | { ok: false; reason?: string; message?: string; check?: string; code?: string };
interface CanSendMod {
  canSend?: (...args: unknown[]) => Promise<GateLike>;
  createSendGate?: (db: Db, o?: { nowMs?: () => number }) => { canSend(ws: string, item: { stepId: string } & Record<string, unknown>): Promise<GateDecision> };
}

/** The send gate for an approved reply: { ok } or { ok: false, reason } in plain words. */
export async function canSend(db: Db, item: { kind: "reply"; replyId: string }, opts: { nowMs: number }): Promise<{ ok: true } | { ok: false; reason: string }> {
  const m = await later<CanSendMod>("send/can-send.ts");
  // D213: a reply is not a sequence step, so BP-12a's step gate cannot load it. The outbox holds a
  // reply (as every send) on the mailbox's reply-capture health (BP-03e/BP-15 replyGate); the seam
  // asks that same check first for the reply's mailbox, then the step gate as before.
  // The reply's mailbox, else the mailbox of the send in its thread, else the workspace's first mailbox.
  const mb = (
    await db.query<{ mailbox_id: string | null }>(
      `select coalesce(r.mailbox_id,
                (select s.mailbox_id from sends s where s.workspace_id = r.workspace_id and s.provider_thread_id = r.thread_id order by s.created_at desc limit 1),
                (select m.id from mailboxes m where m.workspace_id = r.workspace_id order by m.created_at limit 1)) as mailbox_id
         from replies r where r.id = $1`,
      [item.replyId],
    )
  ).rows[0]?.mailbox_id;
  if (mb) {
    const cap = await later<{
      getCaptureView(db: Db, id: string, o: { nowMs: number }): Promise<unknown>;
      replyGate(v: unknown): { ok: true } | { ok: false; message: string };
    }>("mail/capture.ts");
    const rg = cap.replyGate(await cap.getCaptureView(db, mb, { nowMs: opts.nowMs }));
    if (!rg.ok) return { ok: false, reason: rg.message };
  }
  let d: GateLike;
  if (m.createSendGate) {
    const ws = (await db.query<{ workspace_id: string }>("select workspace_id from replies where id = $1", [item.replyId])).rows[0]?.workspace_id ?? "";
    d = await m.createSendGate(db, { nowMs: () => opts.nowMs }).canSend(ws, { stepId: item.replyId, kind: "reply", replyId: item.replyId });
  } else if (m.canSend) {
    d = await m.canSend(db, { kind: "reply", replyId: item.replyId, nowMs: opts.nowMs }, { nowMs: opts.nowMs });
  } else {
    throw new Error("BP-12a's src/lib/send/can-send.ts exports neither createSendGate nor canSend");
  }
  if (d.ok) return { ok: true };
  return { ok: false, reason: d.reason ?? d.message ?? d.check ?? d.code ?? "blocked" };
}
