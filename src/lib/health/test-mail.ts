/**
 * "Send a test to myself" (BP-11, D116 as amended by D118, D440, D442). The founder sends one
 * plain email to their own signed-in address so the sending-health step can read its
 * DKIM-Signature. This is NOT a prospect send: it never goes through the outbox (`sends`) or
 * canSend, and its own sender has two guards that cannot be skipped:
 *   1. the recipient is the signed-in founder's address, and only that address (no cc, no bcc);
 *   2. the recipient is never an address in `people` (checked by plain address and by hash).
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import type { GmailAdapter } from "../mail/gmail";
import { buildRawMessage, MailHeaderError, newMessageId } from "../mail/mime";
import { emailHash, normalizeEmail } from "../suppression/hash";

export type FounderOnlyCode = "not_founder" | "recipient_in_people" | "invalid_address" | "send_failed";

export type FounderOnlyResult = { ok: true; messageId: string } | { ok: false; code: FounderOnlyCode; message: string };

export interface FounderOnlyDeps {
  gmail: Pick<GmailAdapter, "sendRaw">;
  founderEmail: string;
  nowMs: number;
}

const SINGLE_ADDRESS = /^[^@\s<>",;:()[\]\\]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/;

const MESSAGES: Record<FounderOnlyCode, string> = {
  not_founder: "Test emails go only to your own address.",
  recipient_in_people: "That address belongs to a contact, so a test can't go to it.",
  invalid_address: "That isn't a single valid email address.",
  send_failed: "Gmail didn't send the test. Try again.",
};

const refuse = (code: FounderOnlyCode, message = MESSAGES[code]): FounderOnlyResult => ({ ok: false, code, message });

/** True when the address is a `people` row's email (plain, or by its peppered hash). */
async function isPersonAddress(db: Db, address: string): Promise<boolean> {
  const hash = await emailHash(db, address);
  const r = await db.query<{ n: number }>(
    "select count(*)::int as n from people where lower(btrim(email)) = $1 or email_hash = $2",
    [address, hash],
  );
  return Number(r.rows[0]?.n ?? 0) > 0;
}

/**
 * The founder-own-address sender. Refuses anything that is not exactly the signed-in founder's
 * address, and any address in `people` (even the founder's own, should it be stored there).
 */
export async function sendToFounderOnly(
  db: Db,
  deps: FounderOnlyDeps,
  msg: { to: string; subject: string; text: string },
): Promise<FounderOnlyResult> {
  const to = normalizeEmail(msg.to);
  const founder = normalizeEmail(deps.founderEmail);
  if (!SINGLE_ADDRESS.test(to) || !SINGLE_ADDRESS.test(founder)) return refuse("invalid_address");
  if (to !== founder) return refuse("not_founder");
  if (await isPersonAddress(db, to)) return refuse("recipient_in_people");

  const uid = globalThis.crypto.randomUUID();
  const messageId = newMessageId(founder, `selftest.${uid}`);
  let raw: string;
  try {
    raw = buildRawMessage({ from: founder, to: founder, subject: msg.subject, text: msg.text, messageId, gtmId: `selftest.${uid}`, dateMs: deps.nowMs });
  } catch (e) {
    if (e instanceof MailHeaderError) return refuse("invalid_address", "The test email has a line break where it shouldn't.");
    throw e;
  }
  const res = await deps.gmail.sendRaw(raw);
  if (!res.ok) return refuse("send_failed", res.message || MESSAGES.send_failed);
  return { ok: true, messageId: res.data.id };
}

export const TEST_SUBJECT = "Test from your GTM dashboard";
export const TEST_TEXT =
  "This is a test you sent to yourself from your GTM dashboard. It lets the dashboard check that your email is signed. You can delete it.";

/**
 * "Send a test to myself": exactly one email to the signed-in founder, then one audit row
 * ("health.testmail"). A replay of the same idempotency id sends nothing.
 */
export async function sendTestToMyself(
  db: Db,
  ctx: ActionContext,
  input: { gmail: Pick<GmailAdapter, "sendRaw">; founderEmail: string; nowMs: number; idempotencyId: string },
): Promise<ActionResult<{ to: string }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "You don't have permission to do that." };
  // A replay of an id already used sends nothing (the send itself can't sit inside the transaction).
  const used = await db.query<{ n: number }>("select count(*)::int as n from idempotency_keys where id = $1", [input.idempotencyId]);
  if (Number(used.rows[0]?.n ?? 0) > 0) return { ok: true, applied: false, data: null };

  const to = normalizeEmail(input.founderEmail);
  const sent = await sendToFounderOnly(db, { gmail: input.gmail, founderEmail: input.founderEmail, nowMs: input.nowMs }, { to, subject: TEST_SUBJECT, text: TEST_TEXT });
  if (!sent.ok) return { ok: false, code: "invalid", message: sent.message };

  return runAction<{ to: string }>(db, ctx, {
    name: "health.testmail",
    idempotencyId: input.idempotencyId,
    subject: "self",
    run: async () => ({ to }),
  });
}
