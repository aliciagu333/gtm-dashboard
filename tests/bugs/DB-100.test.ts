// DB-100: an export holds only the open workspace and no secret (no AI key, no Google token).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { memoryBackend, KeyStore } from "../../src/lib/ai/keystore";
import { FRESH, memorySink, readZip } from "../support/data-rights";
import { seedSequence } from "../support/approval";
import { exportWorkspace } from "@/lib/rights/export";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-100 export isolation and no secrets", () => {
  it("ws2 canary rows and a planted key are not in ws1's export", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-100 "Given ws2 canary rows and a planted key, When ws1 exports, Then neither is in the file."
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const ws2 = (await db.query<{ id: string }>("insert into workspaces (name) values ('Canary WS2') returning id")).rows[0].id;
    await db.query("insert into accounts (workspace_id, domain_norm, status, name) values ($1, 'ws2-canary.example.com', 'universe', 'WS2-CANARY-ROW')", [ws2]);
    const key = ["sk", "ant", "api03", "k".repeat(30)].join("-");
    const store = new KeyStore({ backend: memoryBackend() });
    await store.save(key);
    const sink = memorySink();
    expect((await exportWorkspace(db, { ws: s.ws, signIn: FRESH, mode: "stream", sink })).ok).toBe(true);
    const all = [...readZip(sink.bytes()).values()].join("\n");
    expect(all).not.toContain("WS2-CANARY-ROW");
    expect(all).not.toContain("ws2-canary.example.com");
    expect(all).not.toContain(ws2);
    expect(all).not.toContain(key);
    expect(all).not.toMatch(/sk-ant-/);
  });
});
