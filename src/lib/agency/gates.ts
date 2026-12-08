/**
 * Send gates for agency-managed workspaces (BP-33, F-S8-04, GC-A7). Nothing sends while the
 * client founder's Owner seat is pending, nor before a sign-off is logged. The agency Admin can
 * never remove the Owner. The per-domain cap stays per client mailbox domain (EM-57, D662).
 */
import type { Db } from "@/lib/db/open";
import type { ActionContext } from "@/lib/db/action";
import { ownerSeat } from "@/lib/shared/setup";

export type SendBlockReason = "owner_pending" | "signoff_missing";

export const SEND_BLOCK_MESSAGES: Record<SendBlockReason, string> = {
  owner_pending: "Nothing can send yet: the client founder has not joined as Owner.",
  signoff_missing: "Nothing can send yet: the sign-off is not logged.",
};

export async function sendBlockedReasons(db: Pick<Db, "query">, ws: string): Promise<SendBlockReason[]> {
  const out: SendBlockReason[] = [];
  if ((await ownerSeat(db as Db, ws)).state !== "active") out.push("owner_pending");
  const w = await db.query<{ a: boolean; s: string | null }>("select agency_managed as a, signoff_logged_at as s from workspaces where id = $1", [ws]);
  if (w.rows[0]?.a && w.rows[0].s === null) out.push("signoff_missing");
  return out;
}

export const OWNER_REMOVE_REFUSED = "The Owner can't be removed. Only the Owner can hand over the workspace.";

/** The agency Admin trying to remove the Owner: always refused, and nothing changes (GC-A7). */
export async function removeOwnerAsAdmin(
  _db: Db,
  _ctx: ActionContext,
  _a: { ws: string },
): Promise<{ ok: false; code: "forbidden"; message: string }> {
  return { ok: false, code: "forbidden", message: OWNER_REMOVE_REFUSED };
}

export const DOMAIN_DAILY_CAP = 30;

const domainOf = (mailbox: string) => mailbox.trim().toLowerCase().split("@")[1] ?? "";

/** Today's sends that count against `domain`'s daily cap: the domain and its subdomains only. */
export function domainCapUse(sends: readonly { mailbox: string; count: number }[], domain: string): { used: number; cap: number; over: boolean } {
  const d = domain.trim().toLowerCase();
  const used = sends.filter((s) => {
    const m = domainOf(s.mailbox);
    return m === d || m.endsWith(`.${d}`);
  }).reduce((a, s) => a + s.count, 0);
  return { used, cap: DOMAIN_DAILY_CAP, over: used > DOMAIN_DAILY_CAP };
}
