import { describe, it, expect } from "vitest";
import { fakeStorageEnv } from "../support/db";
import {
  storageStatus,
  detectEphemeral,
  PERSIST_DENIED_MESSAGE,
  PRIVATE_WINDOW_MESSAGE,
} from "../../src/lib/storage/health";

describe("BP-01a storage health", () => {
  it("warns about possible data clearing when persist() returns false", async () => {
    // @spec: prompts/BP-01a-browser-database.md "Your browser may clear data"
    const env = fakeStorageEnv({ persist: false, persisted: false, usage: 1_000_000, quota: 500_000_000 });
    const status = await storageStatus(env);
    expect(status.persisted).toBe(false);
    expect(status.message).toBe(PERSIST_DENIED_MESSAGE);
    expect(PERSIST_DENIED_MESSAGE).toContain("keep backups on");
  });

  it("disables real work in a private window but still allows demo mode", async () => {
    // @spec: prompts/BP-01a-browser-database.md "Private window: your work won't be kept"
    // A private window: persistence refused and only a tiny ephemeral quota.
    const env = fakeStorageEnv({ persist: false, persisted: false, usage: 0, quota: 1_000_000 });
    const result = await detectEphemeral(env);
    expect(result.ephemeral).toBe(true);
    expect(result.message).toBe(PRIVATE_WINDOW_MESSAGE);
    expect(result.realWorkAllowed).toBe(false);
    expect(result.demoAllowed).toBe(true);
  });
});
