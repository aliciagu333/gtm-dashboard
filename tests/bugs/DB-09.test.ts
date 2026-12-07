// DB-09 (home BP-05a, browser-first rewrite D170): every upsert names a declared unique key and
// runs through the action wrapper (permission map, audit, idempotency).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, idem, withStage } from "../support/research-engine";
import { upsertAccount } from "@/lib/research/accounts";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-09 upserts on a declared key, through the wrapper", () => {
  it("the same normalized domain upserted by the Owner updates one row and writes one audit row each time", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-09 proof test (insert and conflict paths)
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a0 = await count(db, "select 1 from audit_log");
    expect((await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") })).ok).toBe(true);
    expect(await count(db, "select 1 from audit_log")).toBe(a0 + 1);
    expect((await upsertAccount(db, ctx, { domain: "www.acme.example", name: "Acme Ltd", idempotencyId: idem("a") })).ok).toBe(true);
    expect(await count(db, "select 1 from accounts")).toBe(1);
    expect((await db.query<{ name: string }>("select name from accounts")).rows[0].name).toBe("Acme Ltd");
    expect(await count(db, "select 1 from audit_log")).toBe(a0 + 2);
  });

  it("a Viewer context is refused by the permission map and nothing changes", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-09 "When a Viewer context (permission map) upserts, Then it is refused and nothing changes"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") });
    const cc = await db.changeCounter();
    const r = await upsertAccount(db, { ...ctx, role: "viewer" }, { domain: "acme.example", name: "Hijacked", idempotencyId: idem("a") });
    expect(r).toMatchObject({ ok: false, code: "forbidden" });
    expect(await db.changeCounter()).toBe(cc);
    expect((await db.query<{ name: string }>("select name from accounts")).rows[0].name).toBe("Acme");
  });

  it("accounts declare unique (workspace_id, domain_norm)", async () => {
    // @spec: docs/spec/DATA_MODEL.md §3b accounts "C: unique (workspace_id, domain_norm)"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") });
    await expect(db.raw.query("insert into accounts (workspace_id, domain_norm, name, status) values ($1, 'acme.example', 'Dup', 'universe')", [ctx.ws])).rejects.toThrow();
  });
});
