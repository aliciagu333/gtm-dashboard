/**
 * Which address setup trusts after a page load has dropped the sign-in token (D269). The address
 * from a first sign-in is kept for this tab only: settings_local founder_email is what the send
 * gate reads as the founder, and a sign-in that opens setup must not set it.
 */
import type { Db } from "@/lib/db/open";
import { getActiveMailbox } from "@/lib/mail/mailbox";

const TAB_KEY = "gtm.setup.address";

export function rememberTabAddress(email: string | null | undefined): void {
  if (!email) return;
  memory = email;
  try {
    sessionStorage.setItem(TAB_KEY, email);
  } catch {
    // Storage is blocked: the in-memory note covers this page.
  }
}

/** Kept in memory too, for a browser that refuses session storage. */
let memory: string | null = null;

function tabAddress(): string | null {
  try {
    return sessionStorage.getItem(TAB_KEY) ?? memory;
  } catch {
    return memory;
  }
}

/**
 * `expected` is the only account Connect Gmail may accept; `founder` is where the test email goes
 * when no token is held. A connected mailbox comes first in both: never a second Google account.
 */
export async function setupAddresses(db: Db, signedIn: string | null): Promise<{ expected: string | null; founder: string | null }> {
  const box = (await getActiveMailbox(db, "gmail"))?.address ?? null;
  const r = await db.query<{ a: string | null }>("select value #>> '{}' as a from settings_local where name = 'founder_email'");
  const founder = box ?? r.rows[0]?.a ?? tabAddress();
  return { expected: box ?? signedIn ?? founder, founder };
}
