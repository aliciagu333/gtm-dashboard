import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { KeyStore, memoryBackend } from "@/lib/ai/keystore";
import { saveKey, removeKey } from "@/lib/ai/key-actions";
import { openQuestion, answerQuestion } from "@/lib/jobs/questions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const WS = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
const ctx = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
// D156: short fake key (under the secret-scanner's 20-char run) matching the repo convention.
const KEY = "sk-ant-api03-FAKECONTRACT";

describe("BP-03a interaction contract rows change screen and database (BR-2)", () => {
  it("KEY.save stores the key in the key store only and writes an audit row without the key", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "the screen and database change as its row says"
    db = await openMemoryDb();
    const ws = await WS(db);
    const store = new KeyStore({ backend: memoryBackend() });
    const before = (await db.query<{ n: number }>("select count(*)::int as n from audit_log where action = 'ai.key.save'")).rows[0].n;
    const r = await saveKey(db, store, ctx(ws), KEY);
    expect(r.ok).toBe(true);
    expect(await store.has()).toBe(true);
    const after = await db.query<{ n: number; detail: unknown }[]>("select action, detail from audit_log where action = 'ai.key.save'");
    expect((await db.query<{ n: number }>("select count(*)::int as n from audit_log where action = 'ai.key.save'")).rows[0].n).toBe(before + 1);
    expect(JSON.stringify(after)).not.toContain("sk-ant-");
  });

  it("KEY.remove deletes the key from the store and writes an audit row", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "the screen and database change as its row says"
    db = await openMemoryDb();
    const ws = await WS(db);
    const store = new KeyStore({ backend: memoryBackend() });
    await store.save(KEY);
    const r = await removeKey(db, store, ctx(ws));
    expect(r.ok).toBe(true);
    expect(await store.has()).toBe(false);
    expect((await db.query<{ n: number }>("select count(*)::int as n from audit_log where action = 'ai.key.remove'")).rows[0].n).toBe(1);
  });

  it("ASK.answer closes the question and saves the answer", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "the screen and database change as its row says"
    db = await openMemoryDb();
    const ws = await WS(db);
    const { id } = await openQuestion(db, {
      ws,
      question: "Keep this account?",
      options: [
        { id: "keep", label: "Keep" },
        { id: "skip", label: "Skip" },
      ],
      safeDefault: "skip",
      expiresAtMs: 4_102_444_800_000, // a fixed future instant (CC-25: no Date.now in tests)
    });
    const r = await answerQuestion(db, { ws, id, choice: "keep" });
    expect(r.ok).toBe(true);
    const q = (await db.query<{ status: string; answer: string }>("select status, answer from agent_questions where id = $1", [id])).rows[0];
    expect(q.status).toBe("answered");
    expect(q.answer).toBe("keep");
  });
});
