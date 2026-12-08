/**
 * Domain checks before a company's own pages count as evidence (WEB-33, WEB-34; BP-06).
 * - WEB-34: a parked, for-sale or expired domain (keywords, known parking hosts) is "parked";
 *   it is never researched as the company.
 * - WEB-33: a domain that lands on another registrable domain is "redirected" to it. The final
 *   URL is used when the fetch result shows one; otherwise the text fallback: acquisition
 *   wording ("now part of", "acquired by") followed by another registrable domain. www and
 *   subdomains of the account's domain are the same company. The Owner confirms a redirect
 *   (confirmRedirect) before research continues, then evidence is tagged with the final domain.
 * State: the researcher writes accounts.research_stop_reason (which the account page reads as
 * flags { parked, redirectedTo }) and an agent_questions row unlocking `redirect:<id>:<to>`.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { hostOf } from "./denylist";

export type DomainVerdict = { kind: "ok" } | { kind: "redirected"; to: string } | { kind: "parked" };

export interface DomainPage {
  accountDomain: string;
  url: string;
  /** The URL the fetch ended on, when the fetch result shows it. */
  finalUrl?: string | null;
  text: string;
  title?: string | null;
}

/** Registrable domains that serve domain-parking or domain-sale pages. */
export const PARKING_HOSTS: readonly string[] = [
  "sedoparking.com", "sedo.com", "parkingcrew.net", "bodis.com", "above.com", "dan.com", "afternic.com",
  "hugedomains.com", "undeveloped.com", "parklogic.com", "domainmarket.com", "buydomains.com", "uniregistry.com",
];

const PARKED_TEXT: readonly RegExp[] = [
  /\bdomain\b[^.!?]{0,60}\b(?:is|may be|might be)\s+for sale\b/i,
  /\b(?:is|domain)\s+parked\b|\bparked (?:free|domain|page)\b/i,
  /\b(?:buy|get|purchase)\s+this domain\b/i,
  /\binquire about (?:this|the) domain\b/i,
  /\bdomain(?: name)? (?:has )?expired\b/i,
];

const ACQUIRED = /\b(?:now (?:a )?part of|(?:has been |was )?acquired by|is now owned by|merged (?:with|into))\b/gi;
const DOMAIN_IN_TEXT = /\b(?:https?:\/\/)?((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})\b/gi;
/** How far after the acquisition wording the other company's domain may appear. */
const WINDOW = 200;

const registrable = (domainOrUrl: string): string | null => hostOf(/^https?:\/\//i.test(domainOrUrl) ? domainOrUrl : `https://${domainOrUrl}`);

export function classifyDomainPage(page: DomainPage): DomainVerdict {
  const own = registrable(page.accountDomain);
  const text = `${page.title ?? ""}\n${page.text ?? ""}`;
  const finalHost = page.finalUrl ? registrable(page.finalUrl) : null;
  if (finalHost && PARKING_HOSTS.includes(finalHost)) return { kind: "parked" };
  if (PARKED_TEXT.some((re) => re.test(text))) return { kind: "parked" };
  if (finalHost && own && finalHost !== own) return { kind: "redirected", to: finalHost };
  for (const m of text.matchAll(ACQUIRED)) {
    const after = text.slice((m.index ?? 0) + m[0].length, (m.index ?? 0) + m[0].length + WINDOW);
    for (const d of after.matchAll(DOMAIN_IN_TEXT)) {
      const host = registrable(d[1].toLowerCase());
      if (host && host !== own) return { kind: "redirected", to: host };
    }
  }
  return { kind: "ok" };
}

export const DOMAIN_MESSAGES = {
  parked: "Not researched: this website looks parked or for sale, so it isn't treated as the company.",
  redirected: (to: string) => `Paused: this website redirects to ${to}. Confirm it's the same company to keep researching.`,
  noRedirect: "There's no website change to confirm for this company.",
} as const;

export const REDIRECT_SAME = "same";
export const REDIRECT_NOT_SAME = "not_same";
export const redirectUnlockPrefix = (accountId: string): string => `redirect:${accountId}:`;

/** The domain the Owner confirmed this account now lives on, or null. */
export async function confirmedRedirect(db: Db, ws: string, accountId: string): Promise<string | null> {
  const r = await db.query<{ unlocks: string }>(
    `select unlocks from agent_questions
      where workspace_id = $1 and status = 'answered' and answer = $2 and unlocks like $3
      order by updated_at desc limit 1`,
    [ws, REDIRECT_SAME, `${redirectUnlockPrefix(accountId)}%`],
  );
  const u = r.rows[0]?.unlocks;
  return u ? u.slice(redirectUnlockPrefix(accountId).length) || null : null;
}

/** The Owner confirms the flagged redirect: the account is researched on the final domain. */
export async function confirmRedirect(
  db: Db,
  ctx: ActionContext,
  input: { accountId: string; idempotencyId: string },
): Promise<ActionResult<{ to: string }>> {
  return runAction(db, ctx, {
    name: "account.confirm_redirect",
    idempotencyId: input.idempotencyId,
    input,
    subject: input.accountId,
    validate: () => (typeof input.accountId === "string" && input.accountId.length > 0 ? true : DOMAIN_MESSAGES.noRedirect),
    run: async (tx) => {
      const r = await tx.query<{ unlocks: string }>(
        `update agent_questions set status = 'answered', answer = $3
          where id = (select id from agent_questions where workspace_id = $1 and status = 'open' and unlocks like $2
                       order by created_at desc limit 1)
          returning unlocks`,
        [ctx.ws, `${redirectUnlockPrefix(input.accountId)}%`, REDIRECT_SAME],
      );
      const u = r.rows[0]?.unlocks;
      if (!u) throw new NoRedirectError();
      await tx.query("update accounts set research_stop_reason = null where id::text = $2 and workspace_id = $1", [ctx.ws, input.accountId]);
      return { to: u.slice(redirectUnlockPrefix(input.accountId).length) };
    },
  }).catch((e: unknown) => {
    if (e instanceof NoRedirectError) return { ok: false as const, code: "invalid" as const, message: DOMAIN_MESSAGES.noRedirect };
    throw e;
  });
}

class NoRedirectError extends Error {}
