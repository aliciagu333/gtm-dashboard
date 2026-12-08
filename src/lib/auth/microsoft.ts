/**
 * Microsoft sign-in for Outlook (BP-26, F-S4-01, EM-25, D591). The ONLY file that names the
 * Microsoft sign-in host; the Outlook adapter (src/lib/mail/outlook.ts) is the only one that
 * names Graph. tooling/checks/site.mjs and tests/bugs/EM-25.bp26.test.ts hold both rules.
 *
 * - MSAL.js (@azure/msal-browser) with the authorization code flow and PKCE, POPUP only (so the
 *   CSP's frame-src stays 'none'), authority `common` so work and personal accounts both work.
 * - Scopes: exactly Mail.Send + Mail.Read (MSAL adds the sign-in basics openid, profile,
 *   offline_access, which grant no mail access). Nothing wider: no read-write mail, drafts or settings.
 * - The token lives in memory only: MSAL's cache is memoryStorage, and this module keeps the
 *   current access token in a variable. Nothing is written to the database, a backup, cookies,
 *   localStorage or sessionStorage.
 * - MSAL and the action wrapper are loaded on demand (dynamic import), never in the first-load
 *   bundle: "Where your data lives" reads MS_LOGIN_ORIGIN from here on every page.
 * - A tenant that blocks apps or needs admin approval gets a plain message and the manual path
 *   (`manualPath: true`), and nothing is written.
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext, ActionResult } from "@/lib/db/action";
import type { OutlookToken } from "@/lib/mail/outlook";

export const OUTLOOK_SCOPES: readonly ["Mail.Send", "Mail.Read"] = Object.freeze(["Mail.Send", "Mail.Read"] as const);
export const MS_LOGIN_ORIGIN = "https://login.microsoftonline.com";
export const MS_AUTHORITY = `${MS_LOGIN_ORIGIN}/common`;

export interface OutlookMsalConfig {
  auth: { clientId: string; authority: string; redirectUri?: string };
  cache: { cacheLocation: "memoryStorage" };
}

/** The MSAL configuration: authority common, cache in memory only. */
export function msalConfig(clientId: string, redirectUri?: string): OutlookMsalConfig {
  return {
    auth: { clientId, authority: MS_AUTHORITY, ...(redirectUri ? { redirectUri } : {}) },
    cache: { cacheLocation: "memoryStorage" },
  };
}

/** What MSAL returns that we read. expiresOn is a Date in MSAL; only getTime() is used. */
export interface MsalAuthResult {
  accessToken: string;
  expiresOn: { getTime(): number } | null;
  scopes: string[];
  account: { username: string } | null;
}

/** The part of MSAL's PublicClientApplication the app uses (popup flow only). */
export interface MsalClient {
  loginPopup(req: { scopes: string[]; prompt?: string }): Promise<MsalAuthResult>;
  acquireTokenSilent?(req: { scopes: string[]; account?: unknown }): Promise<MsalAuthResult>;
}

/** Load the real MSAL client on demand (a dynamic import keeps it out of the first-load bundle). */
export async function loadMsal(clientId: string, redirectUri?: string): Promise<MsalClient> {
  const m = await import("@azure/msal-browser");
  const pca = new m.PublicClientApplication(msalConfig(clientId, redirectUri));
  await pca.initialize();
  return pca as unknown as MsalClient;
}

// ---------------------------------------------------------------- the token, in memory only
let current: OutlookToken | null = null;

/** The current Outlook access token (memory only), or null when not connected in this tab. */
export function getOutlookToken(): OutlookToken | null {
  return current;
}

export function clearOutlookToken(): void {
  current = null;
}

export type OutlookConnectCode = "admin_blocked" | "popup_blocked" | "cancelled" | "scope_missing" | "failed";

export type OutlookConnectResult =
  | (ActionResult<{ mailboxId: string; address: string }> & { manualPath?: undefined })
  | { ok: false; code: OutlookConnectCode; message: string; manualPath: boolean };

export const OUTLOOK_CONNECT_MESSAGES = {
  why: "We ask Microsoft for two things: to send the emails you approve, and to read replies so we stop the moment someone answers.",
  admin_blocked:
    "Your organization's IT admin has to approve this app before it can use your Outlook. Ask them to approve it, or send by hand for now: copy each approved email and send it from Outlook yourself.",
  popup_blocked: "Your browser blocked the Microsoft sign-in window. Allow pop-ups for this site and try again.",
  cancelled: "The Microsoft sign-in window was closed before it finished. Try again when you're ready.",
  scope_missing: "We need send and read to stop on replies. Accept both when Microsoft asks.",
  failed: "Microsoft sign-in didn't finish. Try again in a minute.",
} as const;

function classify(e: unknown): OutlookConnectCode {
  const x = (e ?? {}) as { errorCode?: unknown; subError?: unknown; message?: unknown };
  const t = [x.errorCode, x.subError, x.message].filter((v) => typeof v === "string").join(" ");
  if (/popup_window_error|empty_window_error|popup.*blocked/i.test(t)) return "popup_blocked";
  if (/user_cancelled|user_canceled/i.test(t)) return "cancelled";
  if (/consent_required|access_denied|AADSTS65001|AADSTS90094|AADSTS90095|admin|interaction_required.*policy|AADSTS53003/i.test(t)) return "admin_blocked";
  return "failed";
}

const has = (granted: string[], s: string) => granted.some((g) => g.toLowerCase() === s.toLowerCase() || g.toLowerCase().endsWith("/" + s.toLowerCase()));

/**
 * INBOX.outlook: the founder's click opens Microsoft's popup; the grant must cover Mail.Send and
 * Mail.Read. Records the mailbox (mail_provider outlook, capture "Checking…") through the action
 * wrapper (audit row inbox.outlook.connect). Reconnecting the same address clears a pause.
 */
export async function connectOutlook(
  db: Db,
  ctx: ActionContext,
  i: { msal: MsalClient; idempotencyId: string; nowMs: number },
): Promise<OutlookConnectResult> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the workspace Owner can connect a mailbox." };
  let res: MsalAuthResult;
  try {
    res = await i.msal.loginPopup({ scopes: [...OUTLOOK_SCOPES], prompt: "select_account" });
  } catch (e) {
    const code = classify(e);
    return { ok: false, code, message: OUTLOOK_CONNECT_MESSAGES[code], manualPath: code === "admin_blocked" };
  }
  const granted = res.scopes ?? [];
  if (!OUTLOOK_SCOPES.every((s) => has(granted, s))) {
    return { ok: false, code: "scope_missing", message: OUTLOOK_CONNECT_MESSAGES.scope_missing, manualPath: false };
  }
  const address = (res.account?.username ?? "").trim().toLowerCase();
  const nowMs = i.nowMs;
  const { runAction } = await import("@/lib/db/action");
  const r = await runAction(db, ctx, {
    name: "inbox.outlook.connect",
    idempotencyId: i.idempotencyId,
    input: { address },
    validate: () => (/^[^@\s]+@[^@\s]+$/.test(address) ? true : "Microsoft didn't tell us which mailbox you signed in with. Try again."),
    subject: address,
    run: async (tx) => {
      const scopes = [...OUTLOOK_SCOPES];
      const existing = await tx.query<{ id: string }>("select id from mailboxes where workspace_id = $1 and lower(address) = $2", [ctx.ws, address]);
      if (existing.rows.length) {
        const id = existing.rows[0].id;
        await tx.query(
          `update mailboxes set mail_provider = 'outlook', scopes_granted = $2, paused_reason = null, capture_status = 'checking', capture_reason = null,
             backoff_until = null, backoff_ms = null, last_check_error = null where id = $1`,
          [id, scopes],
        );
        return { mailboxId: id, address };
      }
      const ins = await tx.query<{ id: string }>(
        `insert into mailboxes (workspace_id, address, mail_provider, scopes_granted, capture_status, connected_at, created_by)
         values ($1, $2, 'outlook', $3, 'checking', to_timestamp($4::double precision / 1000), $5) returning id`,
        [ctx.ws, address, scopes, nowMs, ctx.actorId ?? null],
      );
      return { mailboxId: ins.rows[0].id, address };
    },
  });
  if (r.ok) {
    current = { accessToken: res.accessToken, expiresAtMs: res.expiresOn?.getTime() ?? nowMs + 3600_000, email: address, scopes: granted };
  }
  return r;
}

/**
 * INBOX.outlook.off: pause the mailbox as 'disconnected' (capture bad, every queued send blocked
 * by the send gate until the founder connects again), forget the token in this tab, audit row
 * inbox.outlook.off. Nothing is deleted.
 */
export async function disconnectOutlook(db: Db, ctx: ActionContext, i: { mailboxId: string; idempotencyId: string; nowMs: number }): Promise<ActionResult<{ mailboxId: string }>> {
  const { runAction } = await import("@/lib/db/action");
  const r = await runAction(db, ctx, {
    name: "inbox.outlook.off",
    idempotencyId: i.idempotencyId,
    input: i,
    subject: i.mailboxId,
    run: async (tx) => {
      const up = await tx.query<{ id: string }>(
        `update mailboxes set paused_reason = 'disconnected', capture_status = 'bad', capture_reason = 'disconnected'
          where id = $1 and workspace_id = $2 and mail_provider = 'outlook' returning id`,
        [i.mailboxId, ctx.ws],
      );
      if (!up.rows.length) throw new NotOutlookError();
      return { mailboxId: i.mailboxId };
    },
  }).catch((e: unknown) => {
    if (e instanceof NotOutlookError) return { ok: false as const, code: "invalid" as const, message: "There is no Outlook mailbox to disconnect." };
    throw e;
  });
  if (r.ok) current = null;
  return r;
}

class NotOutlookError extends Error {}
