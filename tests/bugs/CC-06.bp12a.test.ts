// CC-06 re-test for BP-12a (home BP-00a): the gate and counter tests run against the real
// migrated database, never a mock of it, and every new table is in the real schema.
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { openMemoryDb, type Db } from "../support/db";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("CC-06 BP-12a integration really runs", () => {
  it("send_counters and health_events exist in the migrated database", async () => {
    db = await openMemoryDb();
    const r = await db.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = 'public' and table_name in ('send_counters', 'health_events')");
    expect(r.rows.map((x) => x.t).sort()).toEqual(["health_events", "send_counters"]);
  });

  it("no BP-12a test mocks the database or the gate", () => {
    const files = [
      ...readdirSync(path.join(ROOT, "tests", "acceptance")).filter((f) => f.startsWith("bp-12a-")).map((f) => path.join(ROOT, "tests", "acceptance", f)),
      ...readdirSync(path.join(ROOT, "tests", "bugs")).filter((f) => f.includes(".bp12a.")).map((f) => path.join(ROOT, "tests", "bugs", f)),
    ];
    expect(files.length).toBeGreaterThan(3);
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      expect({ f: path.basename(f), mocked: src.includes("vi" + ".mock(") }).toEqual({ f: path.basename(f), mocked: false });
    }
  });
});
