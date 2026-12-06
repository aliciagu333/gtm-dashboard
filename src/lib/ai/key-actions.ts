/**
 * The Owner-only actions for the founder's AI key (interaction contract KEY.save / KEY.remove).
 * Both go through the one action wrapper (rail BR-3) so each writes exactly one audit row — and
 * the key itself never touches the database: it is stored in the separate KeyStore, and the
 * audit detail is empty, so no `sk-ant-` string is ever persisted (SEC-52).
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { KeyStore, isAnthropicKeyShape } from "./keystore";

export async function saveKey(db: Db, store: KeyStore, ctx: ActionContext, raw: string): Promise<ActionResult<null>> {
  if (!isAnthropicKeyShape(raw)) {
    return { ok: false, code: "invalid", message: "That doesn't look like an Anthropic key (it should start with sk-ant-)." };
  }
  const res = await runAction<null>(db, ctx, {
    name: "ai.key.save",
    idempotencyId: `ai.key.save:${crypto.randomUUID()}`,
    subject: "ai_key",
    run: async () => null,
  });
  if (!res.ok) return res;
  // Stored outside the database, only after the Owner check and audit row succeeded.
  await store.save(raw);
  return res;
}

export async function removeKey(db: Db, store: KeyStore, ctx: ActionContext): Promise<ActionResult<null>> {
  const res = await runAction<null>(db, ctx, {
    name: "ai.key.remove",
    idempotencyId: `ai.key.remove:${crypto.randomUUID()}`,
    subject: "ai_key",
    run: async () => null,
  });
  if (!res.ok) return res;
  await store.remove();
  return res;
}
