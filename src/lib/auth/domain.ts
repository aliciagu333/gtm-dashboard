/**
 * Company sign-in (F-S8-11, D640): "Only allow accounts from {domain}". Google's `hd` value for
 * the signed-in account is the authoritative Workspace claim; an email's domain alone never admits
 * anyone, a personal account (no `hd`) is refused, and the email must be verified. A refusal
 * discards the token and opens no database and reads no Drive. The setting lives in
 * settings_local (so it travels in every backup) and in a small mirror on this device, read at
 * sign-in before anything opens (D644). This is a check for the founder's own company; the real
 * lock is the Workspace admin's app access control (docs/WORKSPACE_ADMIN_GUIDE.md).
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export interface GoogleIdentity {
  email: string;
  email_verified: boolean;
  hd?: string | null;
}

export type DomainCode = "not_on_domain" | "personal_account" | "email_unverified" | "invalid_domain";
export type DomainCheck = { ok: true } | { ok: false; code: DomainCode; message: string };

export const SETTING_NAME = "signin.domain_restriction";
const MIRROR_KEY = "gtm.signin_domain";

/** Lower-case, trimmed, trailing dot removed, Unicode labels in punycode; null when not a domain. */
function normalizeDomain(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim().toLowerCase().replace(/\.$/, "");
  if (!s) return null;
  const ascii = toAscii(s);
  if (!ascii || !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/.test(ascii)) return null;
  return ascii;
}

function toAscii(s: string): string {
  if (/^[\x00-\x7f]*$/.test(s)) return s;
  try {
    return new URL(`http://${s}`).hostname;
  } catch {
    return "";
  }
}

export function checkSignInDomain(input: { restriction: string | null; identity: GoogleIdentity }): DomainCheck {
  const want = normalizeDomain(input.restriction);
  if (!input.restriction || !want) return { ok: true };
  const { identity } = input;
  if (!identity.email_verified) {
    return { ok: false, code: "email_unverified", message: "Google has not confirmed this email address yet. Confirm it with Google, then sign in again." };
  }
  if (!identity.hd) {
    return { ok: false, code: "personal_account", message: `This workspace only allows company accounts from ${want}. Sign in with your ${want} account.` };
  }
  if (normalizeDomain(identity.hd) !== want) {
    return { ok: false, code: "not_on_domain", message: `This workspace only allows accounts from ${want}. Sign in with your ${want} account.` };
  }
  return { ok: true };
}

export interface SignInDeps {
  openDatabase: () => Promise<void>;
  readDrive: () => Promise<void>;
  discardToken: () => void;
}

/** Admit or refuse a fresh sign-in. A refusal only discards the token. */
export async function completeSignIn(
  input: { restriction: string | null; identity: GoogleIdentity; token: unknown },
  deps: SignInDeps,
): Promise<DomainCheck> {
  const verdict = checkSignInDomain({ restriction: input.restriction, identity: input.identity });
  if (!verdict.ok) {
    deps.discardToken();
    return verdict;
  }
  await deps.openDatabase();
  await deps.readDrive();
  return verdict;
}

/** Turn the rule on (a domain) or off (null). The Owner's own account must match when turning it on. */
export async function setDomainRestriction(
  db: Db,
  ctx: ActionContext,
  input: { domain: string | null; currentIdentity: GoogleIdentity },
): Promise<ActionResult<{ domain: string | null }>> {
  const domain = input.domain === null ? null : normalizeDomain(input.domain);
  // Once a rule is on, only an account that passes it may change or remove it.
  const saved = await readDomainRestriction(db);
  const res = await runAction(db, ctx, {
    name: "signin.domain.set",
    idempotencyId: `signin.domain.set:${globalThis.crypto.randomUUID()}`,
    input,
    validate: () => {
      if (saved) {
        const current = checkSignInDomain({ restriction: saved, identity: input.currentIdentity });
        if (!current.ok) return `Only an account from ${saved} can change this rule. ${current.message}`;
      }
      if (input.domain === null) return true;
      if (!domain) return "Enter a company domain, like acme.com.";
      const own = checkSignInDomain({ restriction: domain, identity: input.currentIdentity });
      return own.ok ? true : `Your own account must be from ${domain} to turn this on. ${own.message}`;
    },
    run: async (tx) => {
      if (domain === null) await tx.query("delete from settings_local where name = $1", [SETTING_NAME]);
      else
        await tx.query(
          "insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do update set value = excluded.value",
          [SETTING_NAME, JSON.stringify({ domain })],
        );
      return { domain };
    },
  });
  if (res.ok) writeMirror(domain);
  return res;
}

export async function readDomainRestriction(db: Db): Promise<string | null> {
  const r = await db.query<{ value: { domain?: string } | string }>("select value from settings_local where name = $1", [SETTING_NAME]);
  const v = r.rows[0]?.value;
  if (!v) return null;
  const o = typeof v === "string" ? (JSON.parse(v) as { domain?: string }) : v;
  return normalizeDomain(o.domain ?? null);
}

/** The device mirror read at sign-in, before the database opens. */
export function readMirror(): string | null {
  try {
    return typeof localStorage === "undefined" ? null : normalizeDomain(localStorage.getItem(MIRROR_KEY));
  } catch {
    return null;
  }
}

export function writeMirror(domain: string | null): void {
  try {
    if (typeof localStorage === "undefined") return;
    if (domain) localStorage.setItem(MIRROR_KEY, domain);
    else localStorage.removeItem(MIRROR_KEY);
  } catch {
    /* storage blocked: the database copy stays the source of truth */
  }
}
