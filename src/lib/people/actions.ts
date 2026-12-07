/**
 * Person email and region actions (BP-06): PERSON.email.verify ("Verify again"),
 * PERSON.email.confirm ("I confirm this address") and PERSON.region.set.
 * Every change goes through runAction (Owner only, idempotent, one audit row).
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { REASONS, type EmailCheck, type EmailStatus, type EmailVerifier } from "../verify/email";

export const REGIONS = ["us", "eu", "uk", "ca", "other", "unknown"] as const;
export type Region = (typeof REGIONS)[number];

export const PEOPLE_MESSAGES = {
  person: "We couldn't find that person.",
  noEmail: "This person has no email address yet.",
  region: "Pick US, UK, EU, Canada or Other.",
  checkFailed: REASONS.dnsDown,
  forbidden: "You don't have permission to do that.",
} as const;

export type VerifyResult =
  | ActionResult<{ status: EmailStatus; check: EmailCheck }>
  | { ok: false; code: "unavailable"; message: string };

async function loadPerson(db: Db, ws: string, personId: string) {
  const r = await db.query<{ id: string; email: string | null; email_status: EmailStatus }>(
    "select id, email, email_status from people where id::text = $1 and workspace_id = $2",
    [personId, ws],
  );
  return r.rows[0] ?? null;
}

/** "Verify again": re-runs the $0 check; provider down leaves the status as it was. */
export async function verifyPersonEmail(
  db: Db,
  ctx: ActionContext,
  verifier: EmailVerifier,
  input: { personId: string; idempotencyId: string },
): Promise<VerifyResult> {
  // Role first, so a refused click never makes a network call.
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: PEOPLE_MESSAGES.forbidden };
  const person = await loadPerson(db, ctx.ws, input.personId);
  if (!person) return { ok: false, code: "invalid", message: PEOPLE_MESSAGES.person };
  if (!person.email) return { ok: false, code: "invalid", message: PEOPLE_MESSAGES.noEmail };

  // The network check runs outside the write transaction.
  const check = await verifier.check(db, ctx.ws, person.email);
  if (check.status === "unverified" && check.reason === REASONS.dnsDown) {
    return { ok: false, code: "unavailable", message: PEOPLE_MESSAGES.checkFailed };
  }

  return runAction(db, ctx, {
    name: "person.email.verify",
    idempotencyId: input.idempotencyId,
    input,
    subject: person.id,
    run: async (tx) => {
      const cur = await tx.query<{ s: EmailStatus; via: string | null }>(
        "select email_status as s, email_verified_via as via from people where id = $1 for update",
        [person.id],
      );
      const was = cur.rows[0].s;
      let status: EmailStatus;
      let via: string | null;
      if (was === "invalid") {
        // A bounce marks an address invalid for good (BP-13): never turned valid again here.
        status = "invalid";
        via = cur.rows[0].via;
      } else if (check.status === "invalid") {
        status = "invalid";
        via = null;
      } else if (check.status === "valid") {
        status = "valid";
        via = check.via;
      } else if (was === "founder_confirmed") {
        // The founder vouched; a "not found" check does not undo that.
        status = was;
        via = cur.rows[0].via;
      } else {
        status = "unverified";
        via = null;
      }
      await tx.query(
        "update people set email_status = $2, email_verified_via = $3, email_checked_at = now() where id = $1",
        [person.id, status, via],
      );
      return { status, check };
    },
  });
}

/** "I confirm this address": the Owner vouches; the address can then be queued. */
export async function confirmPersonEmail(
  db: Db,
  ctx: ActionContext,
  input: { personId: string; idempotencyId: string },
): Promise<ActionResult<{ status: EmailStatus }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: PEOPLE_MESSAGES.forbidden };
  const person = await loadPerson(db, ctx.ws, input.personId);
  if (!person) return { ok: false, code: "invalid", message: PEOPLE_MESSAGES.person };
  if (!person.email) return { ok: false, code: "invalid", message: PEOPLE_MESSAGES.noEmail };
  return runAction(db, ctx, {
    name: "person.email.confirm",
    idempotencyId: input.idempotencyId,
    input,
    subject: person.id,
    run: async (tx) => {
      await tx.query(
        `update people set email_status = 'founder_confirmed', email_verified_via = 'founder',
                email_confirmed_by = $2, email_checked_at = now()
          where id = $1`,
        [person.id, ctx.actorId ?? null],
      );
      return { status: "founder_confirmed" as const };
    },
  });
}

/** Region field (US / UK / EU / Canada / Other); "unknown" stays unknown and is asked at send time. */
export async function setPersonRegion(
  db: Db,
  ctx: ActionContext,
  // region arrives from the UI as a string and is checked at run time against REGIONS.
  input: { personId: string; region: string; idempotencyId: string },
): Promise<ActionResult<{ region: Region }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: PEOPLE_MESSAGES.forbidden };
  const person = await loadPerson(db, ctx.ws, input.personId);
  if (!person) return { ok: false, code: "invalid", message: PEOPLE_MESSAGES.person };
  return runAction(db, ctx, {
    name: "person.region.set",
    idempotencyId: input.idempotencyId,
    input,
    subject: person.id,
    validate: () => ((REGIONS as readonly string[]).includes(input.region) ? true : PEOPLE_MESSAGES.region),
    run: async (tx) => {
      await tx.query("update people set region = $2 where id = $1", [person.id, input.region]);
      return { region: input.region as Region };
    },
  });
}
