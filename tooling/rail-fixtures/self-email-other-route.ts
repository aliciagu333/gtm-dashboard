// Rail fixture (BP-09, D116 as amended by D118, BR-6): a second route to the email-to-self
// sender outside src/lib/notify/. The route check (tooling/checks/self-email-route.mjs) must
// report it: notifications reach only the signed-in founder, through one code path.
import { sendEmailToSelf } from "@/lib/notify/email-self";

export async function emailWeeklyDigestToContacts(args: Parameters<typeof sendEmailToSelf>[1], db: Parameters<typeof sendEmailToSelf>[0]) {
  return sendEmailToSelf(db, args);
}
