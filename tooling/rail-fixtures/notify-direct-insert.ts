// Rail fixture (BP-23, D563, D116): a real-time alert raised outside notify() by writing the
// notification outbox directly, for a type outside the six and with a recipient other than the
// founder. The route check (tooling/checks/notify-route.mjs) must report it.
import type { Db } from "@/lib/db/open";

export async function alertEveryContact(db: Db, ws: string, to: string) {
  await db.query(
    "insert into notifications_outbox (workspace_id, type, channel, recipient, payload) values ($1, 'research_finished', 'browser', $2, '{}'::jsonb)",
    [ws, to],
  );
}
