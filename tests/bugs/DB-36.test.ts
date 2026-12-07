// DB-36 (home BP-05a, re-tested BP-13): unique keys that may hold NULLs still dedupe, and
// emails are normalised before uniqueness.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { idem, withStage } from "../support/research-engine";
import { upsertAccount } from "@/lib/research/accounts";
import { domainHash } from "@/lib/suppression/hash";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-36 NULLs never break uniqueness", () => {
  it("two domain-only suppression rows (email_hash null) for the same domain: the second fails", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-36 "Given insert of 2 rows with same key and null column, Then second fails"
    db = await openMemoryDb();
    const h = await domainHash(db, "acme.example");
    const ins = "insert into suppression_global (email_hash, domain_hash, reason, first_seen_at) values (null, $1, 'dnc_manual', now())";
    await db.raw.query(ins, [h]);
    await expect(db.raw.query(ins, [h])).rejects.toThrow();
  });

  it("'Bob@X.com ' and 'bob@x.com' conflict on people", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-36 "Given Bob@X.com and bob@x.com, Then conflict"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await upsertAccount(db, ctx, { domain: "x.com", name: "X", idempotencyId: idem("a") });
    const accountId = a.ok && a.data ? a.data.accountId : "";
    const ins = "insert into people (workspace_id, account_id, name, email) values ($1, $2, 'Bob', $3)";
    await db.raw.query(ins, [ctx.ws, accountId, "Bob@X.com "]);
    await expect(db.raw.query(ins, [ctx.ws, accountId, "bob@x.com"])).rejects.toThrow();
  });
});
