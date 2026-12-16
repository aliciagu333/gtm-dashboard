/**
 * BP-11's setup steps in the wizard's step registry (contract CT-1/setup-steps, D184;
 * SCREENS_SPEC §2): step 6 "Inbox" (order 60), step 8 "Sending health" (80) and step 9 "Legal"
 * (90). Order 70 stays free for step 7 "Replies". Done state is read from saved data only and
 * reading it never writes (UI-28, UI-91).
 *
 * - Inbox is done once the send mode is chosen (Connect Gmail or Copy and send yourself).
 * - Sending health is done once the founder's domain was checked at least once (a gmail.com
 *   sender's Continue stores its N/A verdict), or on the manual path (warned only, GC-E3). Done
 *   here means "seen", never "passing": the Gmail path's send gate (domainSendGate) still blocks.
 * - Legal is done once the legal identity is complete (GC-F2).
 */
import type { Db } from "../db/open";
import type { SetupStepRegistry } from "../contracts/setup-steps";

export const SENDING_STEP_ORDER = { inbox: 60, health: 80, legal: 90 } as const;

export function registerSendingSteps(registry: SetupStepRegistry, db: Db, opts: { founderEmail: () => string | null }): void {
  const yes = async (sql: string, params: unknown[]): Promise<boolean> => (await db.query<{ ok: boolean }>(sql, params)).rows[0]?.ok === true;
  registry.register({
    id: "inbox",
    order: SENDING_STEP_ORDER.inbox,
    home: "BP-11",
    isDone: (ctx) => yes("select send_mode is not null as ok from workspaces where id = $1", [ctx.ws]),
  });
  registry.register({
    id: "health",
    order: SENDING_STEP_ORDER.health,
    home: "BP-11",
    isDone: async (ctx) => {
      if (await yes("select send_mode = 'manual' as ok from workspaces where id = $1", [ctx.ws])) return true;
      const domain = (opts.founderEmail() ?? "").split("@")[1]?.toLowerCase() ?? "";
      return yes("select exists (select 1 from sending_domains where lower(domain) = $1 and checked_at is not null) as ok", [domain]);
    },
  });
  registry.register({
    id: "legal",
    order: SENDING_STEP_ORDER.legal,
    home: "BP-11",
    isDone: async (ctx) => (await (await import("../legal/identity")).legalIdentityStatus(db, ctx.ws)).complete,
  });
}
