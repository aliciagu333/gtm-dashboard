/**
 * The sample company (BP-24, F-S1-03, D571, Tier 1). It lives only in its own sample database
 * (mode `sample`), never as flagged rows in the real one, so it can never be sent, approved,
 * backed up, exported or counted. Every address is on a reserved test domain (RFC 2606, DB-75),
 * which the send guard refuses on every deployed site as a second wall.
 *
 * The sample is consistent across screens: the one reply in it comes from a person who is in
 * it, and the replies tip names that person (SCREENS_SPEC §8).
 */
import type { Db } from "../db/open";
import { nowMs } from "../clock";
import { runAction, type ActionResult } from "../db/action";
import type { AppMode, ModeSwitch } from "../auth/mode";

export const SAMPLE_COMPANY = { name: "Brightwell Support", domain: "brightwell.example" } as const;

/** The sample's accounts and their one contact each. The first contact is the one who replied. */
const SAMPLE_ACCOUNTS = [
  { name: SAMPLE_COMPANY.name, domain: SAMPLE_COMPANY.domain, person: "Dana Okafor", title: "Head of Support", email: "dana@brightwell.example" },
  { name: "Tallyhoo Health", domain: "tallyhoo.example", person: "Marcus Lee", title: "VP Customer Experience", email: "marcus@tallyhoo.example" },
  { name: "Quarry Lane Software", domain: "quarrylane.example", person: "Priya Raman", title: "Support Operations Lead", email: "priya@quarrylane.example" },
] as const;

const wsOf = async (db: Db): Promise<string> => (await db.query<{ id: string }>("select id from workspaces order by created_at limit 1")).rows[0].id;

/**
 * Fills a sample database with the demo company. Idempotent: a second call finds the rows and
 * changes nothing. Returns the workspace and the name of the person who replied.
 */
export async function seedSampleCompany(db: Db): Promise<{ ws: string; replyFrom: string }> {
  const ws = await wsOf(db);
  const replier = SAMPLE_ACCOUNTS[0];
  const have = await db.query<{ n: number }>("select count(*)::int as n from accounts where workspace_id = $1", [ws]);
  if (Number(have.rows[0].n) > 0) return { ws, replyFrom: replier.person };
  for (const a of SAMPLE_ACCOUNTS) {
    const acc = await db.query<{ id: string }>(
      "insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) returning id",
      [ws, a.domain, a.name],
    );
    const person = await db.query<{ id: string }>(
      "insert into people (workspace_id, account_id, name, title, email) values ($1, $2, $3, $4, $5) returning id",
      [ws, acc.rows[0].id, a.person, a.title, a.email],
    );
    if (a === replier) {
      await db.query(
        `insert into replies (workspace_id, person_id, account_id, gmail_message_id, thread_id, from_address, received_at, intent)
         values ($1, $2, $3, 'sample-reply-1', 'sample-thread-1', $4, now() - interval '2 hours', 'interested')`,
        [ws, person.rows[0].id, acc.rows[0].id, a.email],
      );
    }
  }
  return { ws, replyFrom: replier.person };
}

export interface ClearSampleDeps {
  modes: ModeSwitch;
  /** Deletes the sample database (closes it first). */
  dropSampleDb: () => Promise<void>;
  /** The real database, when the founder is signed in; null for a visitor. */
  realDb: Db | null;
  idempotencyId?: string;
}

/**
 * "Clear sample data": deletes the sample database and leaves the real one untouched. A
 * signed-in founder goes back to their workspace, with one audit row in the real log; a visitor
 * goes back to sign-in with no audit row (the sample has no log of its own).
 */
export async function clearSampleData(deps: ClearSampleDeps): Promise<{ mode: AppMode; audit?: ActionResult<null> }> {
  await deps.dropSampleDb();
  const mode = deps.modes.backToWorkspace();
  if (mode === "connected" && deps.realDb) {
    const ws = await wsOf(deps.realDb);
    const audit = await runAction<null>(deps.realDb, { role: "owner", ws, actorId: null }, {
      name: "sample.clear",
      idempotencyId: deps.idempotencyId ?? `sample.clear:${nowMs()}`,
      run: async () => null,
    });
    return { mode, audit };
  }
  return { mode };
}
