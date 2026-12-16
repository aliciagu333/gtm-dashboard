/**
 * Out-of-office delegate (F-S5-06, D594). BP-15 pauses a contact on an auto-reply (headers) until
 * the return date + 2 days; this adds the delegate the auto-reply names as a SUGGESTION only: a
 * task the Owner confirms before any person row exists, with the do-not-contact list checked at
 * confirm. The delegate is found by code from the text (no model). A reply without auto-reply
 * headers is a human reply: its account already stopped (GC-C2), it is never just paused.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { isSuppressedTarget } from "../suppression/check";
import { oooResumeDate, returnDateFrom } from "../replies/ooo";
import { insertTaskOnce, jobWrite, OPTED_OUT, replyInfo, taskById, ts } from "./common";

export interface Delegate {
  name: string;
  email: string;
}

const EMAIL = "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}";
const NAME = "[A-Z][\\p{L}'’-]+(?:\\s+[A-Z][\\p{L}'’-]+){1,2}";
const PATTERNS = [
  new RegExp(`(?:contact|reach(?: out to)?|email|write to|ask|speak (?:to|with)|get in touch with)\\s+(${NAME})\\s*(?:at|on|via|:|,|\\(|<)\\s*(${EMAIL})`, "u"),
  new RegExp(`(${NAME})\\s*[(<]\\s*(${EMAIL})\\s*[)>]`, "u"),
];

/** The delegate an out-of-office text names ("please contact Sam Ortiz at sam@..."), or null. */
export function findDelegate(text: string): Delegate | null {
  const t = String(text ?? "").slice(0, 5_000);
  for (const re of PATTERNS) {
    const m = re.exec(t);
    if (m) return { name: m[1].trim(), email: m[2].replace(/[.,;)]+$/, "").toLowerCase() };
  }
  return null;
}

const parseNote = (note: string | null): Delegate | null => {
  try {
    const d = JSON.parse(note ?? "") as Delegate;
    return d && typeof d.name === "string" && typeof d.email === "string" ? d : null;
  } catch {
    return null;
  }
};

/**
 * An out-of-office reply: pauses the contact (auto-reply only, as BP-15) and suggests the delegate
 * as a task. Idempotent: a re-run returns the same task.
 */
export async function onOutOfOffice(db: Db, a: { replyId: string; nowMs: number; zone?: string }): Promise<{ taskId: string | null; delegate: Delegate | null }> {
  const r = await replyInfo(db, a.replyId);
  if (!r) return { taskId: null, delegate: null };
  const found = findDelegate(r.body);
  const delegate = found && found.email !== (r.personEmail ?? "").toLowerCase() ? found : null;
  const zone = a.zone ?? "UTC";
  const out = await jobWrite(db, `task.ooo_delegate:${r.id}`, r.ws, "task.ooo_delegate.suggest", r.id, async (tx) => {
    if (r.auto && r.personId) {
      // GC-C2 (BP-15): pause only this contact until the return date + 2 days, remembering each step's state.
      const resumeOn = oooResumeDate({ receivedAtMs: r.receivedMs, returnDate: returnDateFrom(r.body, r.receivedMs, zone), zone });
      await tx.query("update replies set resume_on = coalesce(resume_on, $2::date), intent = coalesce(intent, 'out_of_office') where id = $1", [r.id, resumeOn]);
      await tx.query(
        `update sequence_steps set cancel_reason = 'ooo:' || status, status = 'blocked'
          where workspace_id = $1 and person_id = $2 and status in ('ready','approved','scheduled')`,
        [r.ws, r.personId],
      );
    }
    if (!delegate) return null;
    return insertTaskOnce(tx, { ws: r.ws, kind: "ooo_delegate", accountId: r.accountId, personId: r.personId, dueMs: a.nowMs, sourceRef: r.id, note: JSON.stringify(delegate) });
  });
  if (out) return { taskId: out.id, delegate };
  const t = await db.query<{ id: string }>("select id from tasks where kind = 'ooo_delegate' and source_ref = $1", [r.id]);
  return { taskId: t.rows[0]?.id ?? null, delegate };
}

class DelegateRefusal extends Error {}

/** OOO.delegate "Add as contact": only after the Owner confirms; a suppressed delegate is refused. */
export async function confirmDelegate(db: Db, ctx: ActionContext, a: { taskId: string; idempotencyId: string; nowMs: number }): Promise<ActionResult<{ personId: string }>> {
  // Read and checked inside the action's transaction (a read right after the click sees the result).
  return runAction(db, ctx, {
    name: "ooo.delegate.confirm",
    idempotencyId: a.idempotencyId,
    subject: a.taskId,
    input: a,
    run: async (tx) => {
      const t = await taskById(tx, ctx.ws, a.taskId);
      const d = t?.kind === "ooo_delegate" ? parseNote(t.note) : null;
      if (!t || !d || !t.account_id) throw new DelegateRefusal("We couldn't find that suggestion.");
      if (await isSuppressedTarget(tx, { email: d.email })) throw new DelegateRefusal(OPTED_OUT(d.name));
      const cur = await tx.query<{ status: string }>("select status from tasks where id = $1 for update", [t.id]);
      if (cur.rows[0]?.status !== "open") throw new DelegateRefusal("This suggestion was already handled.");
      const existing = await tx.query<{ id: string }>("select id from people where workspace_id = $1 and lower(email) = $2 limit 1", [ctx.ws, d.email]);
      const personId =
        existing.rows[0]?.id ??
        (
          await tx.query<{ id: string }>(
            "insert into people (workspace_id, account_id, name, email, region) values ($1, $2, $3, $4, 'unknown') returning id",
            [ctx.ws, t.account_id, d.name, d.email],
          )
        ).rows[0].id;
      await tx.query(`update tasks set status = 'done', updated_at = ${ts("$2")} where id = $1`, [t.id, a.nowMs]);
      return { personId };
    },
  }).catch((e: unknown) => {
    if (e instanceof DelegateRefusal) return { ok: false as const, code: "invalid" as const, message: e.message };
    throw e;
  });
}
