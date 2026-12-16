/**
 * Referral (F-S5-08, D594): the reply's draft thanks them and asks permission to mention them;
 * once the Owner confirms permission was asked, the referred person becomes a top-priority account
 * the same day (top_priority_reason = referral, D580), with a task. A referred person (or domain)
 * already on the do-not-contact list is refused with the reason and nothing is created.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { isSuppressedTarget } from "../suppression/check";
import { domainHash } from "../suppression/hash";
import { normalizeDomain } from "../research/domain";
import { insertTaskOnce, nameFromDomain, OPTED_OUT, ts } from "./common";

export const REFERRAL_MESSAGES = {
  permission: "Ask them first: tick that you asked permission to mention them.",
  email: "Add the referred person's work email.",
  name: "Add the referred person's name.",
  reply: "We couldn't find that reply.",
} as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class ReferralRefusal extends Error {}

export async function acceptReferral(
  db: Db,
  ctx: ActionContext,
  a: { replyId: string; name: string; email: string; permissionAsked: boolean; idempotencyId: string; nowMs: number },
): Promise<ActionResult<{ accountId: string; personId: string }>> {
  const name = String(a.name ?? "").trim();
  const email = String(a.email ?? "").trim().toLowerCase();
  if (a.permissionAsked !== true) return { ok: false, code: "invalid", message: REFERRAL_MESSAGES.permission };
  if (!name) return { ok: false, code: "invalid", message: REFERRAL_MESSAGES.name };
  if (!EMAIL.test(email)) return { ok: false, code: "invalid", message: REFERRAL_MESSAGES.email };
  const domain = normalizeDomain(email.split("@")[1]) ?? email.split("@")[1];
  // Read and checked inside the action's transaction (a read right after the click sees the result).
  return runAction(db, ctx, {
    name: "referral.accept",
    idempotencyId: a.idempotencyId,
    subject: a.replyId,
    input: { replyId: a.replyId, name, email },
    run: async (tx) => {
      const reply = await tx.query<{ id: string }>("select id from replies where id::text = $1 and workspace_id = $2", [a.replyId, ctx.ws]);
      if (!reply.rows[0]) throw new ReferralRefusal(REFERRAL_MESSAGES.reply);
      if (await isSuppressedTarget(tx, { email })) throw new ReferralRefusal(OPTED_OUT(name));
      const hash = await domainHash(tx, domain);
      await tx.query("insert into accounts (workspace_id, domain_norm, domain_hash, name) values ($1, $2, $3, $4) on conflict (workspace_id, domain_norm) do nothing", [
        ctx.ws,
        domain,
        hash,
        nameFromDomain(domain),
      ]);
      const acct = await tx.query<{ id: string; status: string }>("select id, status from accounts where workspace_id = $1 and domain_norm = $2", [ctx.ws, domain]);
      const accountId = acct.rows[0].id;
      if (acct.rows[0].status === "suppressed") throw new ReferralRefusal(OPTED_OUT(name));
      await tx.query(
        `update accounts set top_priority_reason = 'referral', top_priority_at = ${ts("$2")} where id = $1`,
        [accountId, a.nowMs],
      );
      const existing = await tx.query<{ id: string }>("select id from people where workspace_id = $1 and lower(email) = $2 limit 1", [ctx.ws, email]);
      const personId =
        existing.rows[0]?.id ??
        (await tx.query<{ id: string }>("insert into people (workspace_id, account_id, name, email, region) values ($1, $2, $3, $4, 'unknown') returning id", [ctx.ws, accountId, name, email])).rows[0].id;
      await insertTaskOnce(tx, { ws: ctx.ws, kind: "referral", accountId, personId, dueMs: a.nowMs, sourceRef: a.replyId, note: `Referred by reply ${a.replyId}` });
      return { accountId, personId };
    },
  }).catch((e: unknown) => {
    if (e instanceof ReferralRefusal) return { ok: false as const, code: "invalid" as const, message: e.message };
    throw e;
  });
}

const REF_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const REF_NAME = /(?:talk to|speak (?:to|with)|contact|reach out to|try|ask|email|connect with)\s+([A-Z][\p{L}'’-]+(?:\s+[A-Z][\p{L}'’-]+){1,2})/u;

/** The person a referral reply names ("talk to Jo Kim ..., jo@northwind.example.com"), by code; null when unclear. */
export function findReferral(text: string): { name: string; email: string } | null {
  const t = String(text ?? "").slice(0, 5_000);
  const e = REF_EMAIL.exec(t);
  const n = REF_NAME.exec(t);
  if (!e || !n) return null;
  return { name: n[1].trim(), email: e[0].replace(/[.,;)]+$/, "").toLowerCase() };
}
