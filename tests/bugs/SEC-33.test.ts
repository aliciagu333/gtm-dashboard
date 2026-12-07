// SEC-33 (home BP-05a, re-tested BP-19): no SQL built from strings in the local database.
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { openMemoryDb, type Db } from "../support/db";
import { count, idem, withStage } from "../support/research-engine";
import { upsertAccount, addPerson } from "@/lib/research/accounts";
import { addStep0Customer } from "@/lib/research/step0";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const PAYLOAD = "' or 1=1--";

function files(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(p) ? [p] : [];
  });
}

describe("SEC-33 parameterized queries only", () => {
  it("the payload in every text input of the research engine adds no rows and leaks no SQL", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-33 "G the payload ' or 1=1-- in every search or filter param; W call; T no extra rows and no error leaks SQL"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") });
    const accountId = a.ok && a.data ? a.data.accountId : "";
    const before = await count(db, "select 1 from accounts");
    const results = [
      await upsertAccount(db, ctx, { domain: PAYLOAD, name: PAYLOAD, idempotencyId: idem("a") }),
      await addPerson(db, ctx, { accountId, name: PAYLOAD, email: `x${PAYLOAD}@acme.example`, idempotencyId: idem("p") }),
      await addStep0Customer(db, ctx, { kind: "best", nameOrDomain: PAYLOAD, idempotencyId: idem("s0") }),
    ];
    for (const r of results) if (!r.ok) expect(r.message).not.toMatch(/syntax|select |insert |where |sql|pglite/i);
    expect(await count(db, "select 1 from accounts")).toBeLessThanOrEqual(before + 1);
  });

  it("no BP-05a module builds a query with string interpolation", () => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-33 "ban execute/exec with string concatenation (lint over src and migrations)"
    const dirs = ["src/lib/research", "src/lib/suppression", "src/lib/import"];
    const scanned = dirs.flatMap(files);
    expect(scanned.length).toBeGreaterThan(0);
    const bad: string[] = [];
    for (const f of scanned) {
      const src = readFileSync(f, "utf8");
      if (/\.(query|exec)\(\s*`[^`]*\$\{/.test(src) || /\.(query|exec)\(\s*["'][^"']*["']\s*\+/.test(src)) bad.push(f);
    }
    expect(bad).toEqual([]);
  });
});
