/**
 * The inbox step (BP-11, F-S4-01, GC-A8, EM-14). The founder either connects Gmail (BP-03e's
 * consent) or chooses "Copy and send yourself" (the manual path). With Gmail, the sending
 * address must be the signed-in founder's own Gmail or an alias Gmail lists as verified
 * (users.settings.sendAs.list, readable with the existing gmail.readonly scope; only
 * verificationStatus "accepted" counts). Every write goes through the shared action wrapper.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import type { GmailAdapter, GmailResult } from "../mail/gmail";

export type SendMode = "gmail" | "manual";

export const INBOX_ACTIONS = {
  address: "inbox.address",
  mode: "inbox.mode",
} as const;

export const NOT_YOUR_ADDRESS_MESSAGE =
  "You can only send from the Gmail address you signed in with, or an alias Gmail shows as verified. Add and verify the alias in Gmail settings first.";

export type AddressCheck = { ok: true; address: string } | { ok: false; code: "not_your_address"; message: string };

const norm = (s: string) => s.trim().toLowerCase();
const looksLikeEmail = (s: string) => /^[^@\s<>]+@[^@\s<>]+$/.test(s);

/** GC-A8: exact (trimmed, case-insensitive) match to the signed-in address or a verified alias. */
export function checkSendingAddress(input: { address: string; signedInEmail: string; verifiedAliases: string[] }): AddressCheck {
  const address = norm(input.address ?? "");
  const own = norm(input.signedInEmail ?? "");
  const allowed = new Set([own, ...(input.verifiedAliases ?? []).map(norm)].filter(looksLikeEmail));
  if (!looksLikeEmail(address) || !allowed.has(address)) {
    return { ok: false, code: "not_your_address", message: NOT_YOUR_ADDRESS_MESSAGE };
  }
  return { ok: true, address };
}

/** The verified send-as addresses of the signed-in Gmail (accepted only; the primary is always the founder's own). */
export async function listVerifiedAliases(gmail: GmailAdapter): Promise<GmailResult<string[]>> {
  const r = await gmail.listSendAs();
  if (!r.ok) return r;
  const out: string[] = [];
  for (const a of r.data) {
    const email = norm(a.sendAsEmail);
    if (!looksLikeEmail(email)) continue;
    if (a.verificationStatus !== "accepted" && !(a.isPrimary && a.verificationStatus === "")) continue;
    if (!out.includes(email)) out.push(email);
  }
  return { ok: true, data: out };
}

export async function setSendingAddress(
  db: Db,
  ctx: ActionContext,
  input: { mailboxId: string; address: string; signedInEmail: string; verifiedAliases: string[]; idempotencyId: string },
): Promise<ActionResult<{ address: string }>> {
  const check = checkSendingAddress(input);
  if (!check.ok) return { ok: false, code: "invalid", message: check.message };
  // The mailbox must be this workspace's and be the signed-in Gmail itself.
  const mb = await db.query<{ address: string }>("select address from mailboxes where id = $1 and workspace_id = $2", [input.mailboxId, ctx.ws]);
  if (!mb.rows.length || norm(mb.rows[0].address) !== norm(input.signedInEmail)) {
    return { ok: false, code: "invalid", message: NOT_YOUR_ADDRESS_MESSAGE };
  }
  return runAction(db, ctx, {
    name: INBOX_ACTIONS.address,
    idempotencyId: input.idempotencyId,
    subject: input.mailboxId,
    run: async (tx) => {
      await tx.query("update mailboxes set from_address = $2 where id = $1 and workspace_id = $3", [input.mailboxId, check.address, ctx.ws]);
      return { address: check.address };
    },
  });
}

/** "Connect Gmail" or "Copy and send yourself" (contract row INBOX.manual). */
export async function chooseSendMode(
  db: Db,
  ctx: ActionContext,
  input: { mode: SendMode; idempotencyId: string },
): Promise<ActionResult<{ mode: SendMode }>> {
  return runAction(db, ctx, {
    name: INBOX_ACTIONS.mode,
    idempotencyId: input.idempotencyId,
    input,
    subject: input.mode,
    validate: (x) => {
      const m = (x as { mode?: unknown }).mode;
      return m === "gmail" || m === "manual" ? true : "Choose Connect Gmail or Copy and send yourself.";
    },
    run: async (tx) => {
      await tx.query("update workspaces set send_mode = $2 where id = $1", [ctx.ws, input.mode]);
      return { mode: input.mode };
    },
  });
}

export async function readSendMode(db: Pick<Db, "query">, ws: string): Promise<SendMode | null> {
  const r = await db.query<{ m: SendMode | null }>("select send_mode as m from workspaces where id = $1", [ws]);
  return r.rows[0]?.m ?? null;
}
