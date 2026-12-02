// DB-104: persist() denied or never requested -> status warns and keeps backups on.
import { describe, it, expect } from "vitest";
import { fakeStorageEnv } from "../support/db";
import { storageStatus, PERSIST_DENIED_MESSAGE } from "../../src/lib/storage/health";

describe("DB-104 persistence status", () => {
  it("warns when persistence is denied and is quiet when granted", async () => {
    const denied = await storageStatus(fakeStorageEnv({ persisted: false, persist: false, quota: 5e8, usage: 1e6 }));
    expect(denied.persisted).toBe(false);
    expect(denied.message).toBe(PERSIST_DENIED_MESSAGE);

    const granted = await storageStatus(fakeStorageEnv({ persisted: true, persist: true, quota: 5e8, usage: 1e6 }));
    expect(granted.persisted).toBe(true);
    expect(granted.message).toBeNull();
  });

  it("warns at 70% of quota", async () => {
    const full = await storageStatus(fakeStorageEnv({ persisted: true, persist: true, quota: 1000, usage: 710 }));
    expect(full.atRisk).toBe(true);
  });
});
