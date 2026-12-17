// @spec: issue #170 / DB-101 (D218, D241): in the app a LinkedIn opt-out goes through the shared
// "suppression-write" provider, the one that also adds the opt-out to the add-only Drive keep file.
// Outside a browser (the test runner) upstream.ts loads the real suppress() by path instead.
import { afterEach, describe, expect, it, vi } from "vitest";
import { setProviderForTest } from "@/lib/contracts/providers";
import { suppressTarget } from "@/lib/linkedin/upstream";

describe("LinkedIn opt-out in the browser (D241)", () => {
  afterEach(() => {
    setProviderForTest("suppression-write", undefined);
    vi.unstubAllGlobals();
  });

  it("uses the suppression-write provider (the Drive-backed path), never a Drive-less suppressor", async () => {
    vi.stubGlobal("window", {});
    const suppress = vi.fn(async () => undefined);
    setProviderForTest("suppression-write", { suppress });
    const db = { query: vi.fn(async () => ({ rows: [] })) };
    await suppressTarget(db, "ws-1", { email: "dana@example.com" }, "reply_opt_out");
    expect(suppress).toHaveBeenCalledWith("ws-1", { email: "dana@example.com" }, "reply_opt_out");
    expect(db.query).not.toHaveBeenCalled();
  });
});
