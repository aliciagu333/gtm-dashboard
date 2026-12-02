// DB-106: a private/incognito window is detected; real work is blocked, demo mode allowed.
import { describe, it, expect } from "vitest";
import { fakeStorageEnv } from "../support/db";
import { detectEphemeral, PRIVATE_WINDOW_MESSAGE } from "../../src/lib/storage/health";

describe("DB-106 private-window detection", () => {
  it("blocks real work in an ephemeral window but allows demo mode", async () => {
    const priv = await detectEphemeral(fakeStorageEnv({ persist: false, persisted: false, quota: 1e6, usage: 0 }));
    expect(priv.ephemeral).toBe(true);
    expect(priv.message).toBe(PRIVATE_WINDOW_MESSAGE);
    expect(priv.realWorkAllowed).toBe(false);
    expect(priv.demoAllowed).toBe(true);
  });

  it("treats a persisted window with a real quota as normal", async () => {
    const normal = await detectEphemeral(fakeStorageEnv({ persist: true, persisted: true, quota: 5e8, usage: 1e6 }));
    expect(normal.ephemeral).toBe(false);
    expect(normal.realWorkAllowed).toBe(true);
    expect(normal.message).toBeNull();
  });
});
