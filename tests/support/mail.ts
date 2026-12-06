// Shared helper for BP-03e mail tests: a migrated in-memory database, a connected mailbox,
// the stateful fake Gmail (src/fakes/gmail.ts) and the real Gmail adapter wired to it with a
// controllable clock. Imports src by RELATIVE path (tsx under tests/db has no `@/` alias).
import { openMemoryDb, type Db } from "./db";
import { FakeGmail } from "../../src/fakes/gmail";
import { GmailAdapter } from "../../src/lib/mail/gmail";
import { connectMailbox } from "../../src/lib/mail/mailbox";
import { SCOPE } from "../../src/lib/auth/scopes";
import type { GoogleToken } from "../../src/lib/auth/token";

/** A fixed, realistic instant (D153, D154): Monday 2026-12-07 09:00 in Los Angeles. */
export const T0 = Date.parse("2026-12-07T17:00:00.000Z");
export const ZONE = "America/Los_Angeles";
export const FOUNDER = "founder@example.com";
/** Outside production the only allowed recipient in these tests (BR-6). */
export const TEST_RECIPIENT = "dana@example.com";
export const ALLOWLIST = [TEST_RECIPIENT, "lee@example.com"];
export const MIN = 60_000;

export interface Clock {
  now: number;
}

export function gmailToken(nowMs: number, overrides: Partial<GoogleToken> = {}): GoogleToken {
  return {
    accessToken: "ya29.TESTONLY",
    scopes: [SCOPE.profile, SCOPE.driveAppData, SCOPE.gmailSend, SCOPE.gmailReadonly],
    email: FOUNDER,
    expiresAtMs: nowMs + 60 * MIN,
    ...overrides,
  };
}

export interface MailRig {
  db: Db;
  ws: string;
  ctx: { role: "owner"; ws: string; actorId: null };
  clock: Clock;
  fake: FakeGmail;
  gmail: GmailAdapter;
  token: GoogleToken;
  mailboxId: string;
}

/** A database with the founder's Gmail connected (scopes granted) and nothing checked yet. */
export async function mailRig(opts: { clockStart?: number } = {}): Promise<MailRig> {
  const db = await openMemoryDb();
  const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
  const ctx = { role: "owner" as const, ws, actorId: null };
  const clock: Clock = { now: opts.clockStart ?? T0 };
  const fake = new FakeGmail({ address: FOUNDER, nowMs: () => clock.now });
  const token = gmailToken(clock.now);
  const rig: MailRig = {
    db,
    ws,
    ctx,
    clock,
    fake,
    token,
    mailboxId: "",
    gmail: new GmailAdapter({ transport: fake.transport(), getToken: () => rig.token, nowMs: () => clock.now }),
  };
  const r = await connectMailbox(db, ctx, { address: FOUNDER, scopesGranted: token.scopes, nowMs: clock.now });
  if (!r.ok || !r.data) throw new Error(`connectMailbox failed: ${JSON.stringify(r)}`);
  rig.mailboxId = r.data.mailboxId;
  return rig;
}

export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  return (await db.query<{ n: number }>(sql, params)).rows[0].n;
}
