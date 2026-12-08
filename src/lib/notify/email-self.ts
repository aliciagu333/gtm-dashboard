/**
 * BP-09 email-to-self (D116 as amended by D118, BR-6): the one code path that emails a
 * notification, always to the signed-in founder's own address through their own Gmail. It refuses
 * any other recipient and any address in `people`; the database refuses it too
 * (notifications_outbox guard), and tooling/checks/self-email-route.mjs fails the build if any
 * other file calls it. Nothing here ever addresses a prospect.
 */
import type { Db } from "../db/open";
import { nowMs as clockNowMs } from "../clock";

export interface SelfMailer {
  send(msg: { to: string; raw: string }): Promise<{ ok: true; data: { id: string } } | { ok: false; code?: string; message?: string }>;
}

export type SelfEmailResult = { ok: true; data: { id: string } } | { ok: false; code: "not_signed_in" | "not_founder" | "recipient_in_people" | "not_found" | "send_failed"; message: string };

const norm = (s: string) => s.trim().toLowerCase();
const EMAIL = /^[^@\s]+@[^@\s]+$/;
const b64url = (s: string): string => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const header = (s: string) => s.replace(/[\r\n]+/g, " ").slice(0, 200);

export async function sendEmailToSelf(
  db: Db,
  input: { ws: string; notificationId: string; to: string; signedInEmail: string | null; gmail: SelfMailer; nowMs?: number },
): Promise<SelfEmailResult> {
  const signedIn = input.signedInEmail ? norm(input.signedInEmail) : "";
  if (!signedIn || !EMAIL.test(signedIn)) return { ok: false, code: "not_signed_in", message: "Sign in with Google to get email notifications." };
  const to = norm(String(input.to ?? ""));
  const inPeople = await db.query("select 1 from people where lower(email) = $1 limit 1", [to]);
  if (inPeople.rows.length > 0) return { ok: false, code: "recipient_in_people", message: "Notifications only go to you." };
  if (to !== signedIn) return { ok: false, code: "not_founder", message: "Notifications only go to you." };
  const n = await db.query<{ type: string; payload: { title?: string; link?: string } }>(
    "select type, payload from notifications_outbox where id::text = $1 and workspace_id = $2 and channel = 'in_app'",
    [String(input.notificationId), input.ws],
  );
  const row = n.rows[0];
  if (!row) return { ok: false, code: "not_found", message: "That notification no longer exists." };
  const title = header(row.payload?.title ?? "Update from your GTM dashboard");
  const raw = b64url([`To: ${to}`, `Subject: ${title}`, "MIME-Version: 1.0", "Content-Type: text/plain; charset=UTF-8", "", `${title}\r\n\r\nOpen the dashboard to see it.`].join("\r\n"));
  const sent = await input.gmail.send({ to, raw });
  if (!sent.ok) return { ok: false, code: "send_failed", message: "The email to yourself didn't send. The notification is still in the app." };
  await db.writeInfra(`notify.email_self:${input.notificationId}:${crypto.randomUUID()}`, async (tx) => {
    await tx.query(
      "insert into notifications_outbox (workspace_id, type, channel, recipient, payload, sent_at) values ($1, $2, 'email_self', $3, $4::jsonb, to_timestamp($5 / 1000.0))",
      [input.ws, row.type, to, JSON.stringify({ title, notificationId: input.notificationId }), input.nowMs ?? clockNowMs()],
    );
  });
  return { ok: true, data: { id: sent.data.id } };
}
