/**
 * BP-16's setup step (SCREENS_SPEC §2 step 9, "Legal and booking"): the booking link. Done once a
 * link is saved; registered in the CT-1 setup-step registry so setup resumes here (D184).
 */
import type { PgClient } from "../db/client";
import type { SetupStepRegistry } from "../contracts/setup-steps";

export const BOOKING_STEP_ORDER = 90;

export function registerBookingStep(registry: SetupStepRegistry, db: Pick<PgClient, "query">): void {
  registry.register({
    id: "booking",
    order: BOOKING_STEP_ORDER,
    home: "BP-16",
    isDone: async (ctx) => {
      const r = await db.query<{ ok: boolean }>("select booking_url is not null as ok from workspaces where id = $1", [ctx.ws]);
      return r.rows[0]?.ok === true;
    },
  });
}
