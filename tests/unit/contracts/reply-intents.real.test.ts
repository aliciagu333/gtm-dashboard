// CT-W/reply-intents (D203): BP-15's real reader (src/lib/replies/read.ts) passes the same
// conformance suite as the fake. The suite names workspaces, accounts and replies by short labels;
// the seed writes real rows (uuids) and this adapter maps them back, never changing the reader.
import { replyIntentsConformance } from "../../support/contracts/wave";
import { openMemoryDb } from "../../support/db";
import { createReplyIntentReader } from "@/lib/replies/read";

replyIntentsConformance("real reader (BP-15)", async (rows) => {
  const db = await openMemoryDb();
  const wsIds = new Map<string, string>();
  const labelOf = new Map<string, string>();
  const first = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
  for (const r of rows) {
    if (!wsIds.has(r.ws)) {
      const id = wsIds.size === 0 ? first : (await db.raw.query<{ id: string }>("insert into workspaces (name) values ($1) returning id", [r.ws])).rows[0].id;
      wsIds.set(r.ws, id);
    }
    const ws = wsIds.get(r.ws)!;
    const acc = (await db.raw.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, 'Acme') returning id", [ws, `${r.replyId}.example.com`])).rows[0].id;
    const id = (
      await db.raw.query<{ id: string }>(
        "insert into replies (workspace_id, account_id, gmail_message_id, thread_id, from_address, received_at, is_auto_reply, intent, status) values ($1, $2, $3, $3, 'x@example.com', $4, $5, $6, 'handled') returning id",
        [ws, acc, `gm-${r.replyId}`, r.receivedAt, !r.human, r.intent],
      )
    ).rows[0].id;
    labelOf.set(id, r.replyId);
  }
  const real = createReplyIntentReader(db);
  return {
    async since(ws, fromIso) {
      const got = await real.since(wsIds.get(ws) ?? "00000000-0000-4000-8000-000000000000", fromIso);
      return got.map((g) => ({ ...g, replyId: labelOf.get(g.replyId) ?? g.replyId }));
    },
  };
});
