// DB-72: destructive migrations (DROP/RENAME) are only allowed in a marked *_contract migration.
import { describe, it, expect } from "vitest";
import { findDestructiveMigrations } from "../../src/lib/db/destructive";
import type { Migration } from "../../src/lib/db/migrations";

const mig = (name: string, sql: string): Migration => ({ version: 1, name, sql });

describe("DB-72 destructive-migration guard", () => {
  it("flags DROP and RENAME outside *_contract and allows them inside it", () => {
    expect(findDestructiveMigrations([mig("0001_x", "drop table foo;")]).length).toBe(1);
    expect(findDestructiveMigrations([mig("0001_y", "alter table foo rename column a to b;")]).length).toBe(1);
    expect(findDestructiveMigrations([mig("0001_z", "drop table foo;_contract")]).length).toBe(1); // name must end in _contract, not the sql
    expect(findDestructiveMigrations([mig("0001_drop_contract", "drop table foo;")]).length).toBe(0);
    expect(findDestructiveMigrations([mig("0001_add", "alter table foo add column b text;")]).length).toBe(0);
  });
});
