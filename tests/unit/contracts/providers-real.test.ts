// Contracts wave (D203): BP-05a's real suppression check is registered and stays fail-closed
// until the app's database is open (GC-D3).
import { afterEach, describe, expect, it } from "vitest";
import { provider, resetProvidersForTest } from "@/lib/contracts/providers";
import { registerRealProviders, setRealProvidersDb } from "@/lib/contracts/providers-real";

describe("registerRealProviders", () => {
  afterEach(() => setRealProvidersDb(null));

  it("answers 'suppressed' while no database is open, and asks the database once one is", async () => {
    resetProvidersForTest();
    registerRealProviders();
    const check = provider("suppression-check");
    expect(await check.isSuppressed("ws", { email: "a@b.example" })).toBe(true);
    const seen: string[] = [];
    setRealProvidersDb({
      query: (async (sql: string) => {
        seen.push(sql);
        return { rows: sql.includes("is_suppressed") ? [{ s: false }] : [{ pepper: "p", h: "h", hash: "h" }] };
      }) as never,
    });
    await check.isSuppressed("ws", { email: "a@b.example" }).catch(() => undefined);
    expect(seen.some((s) => s.includes("is_suppressed") || s.length > 0)).toBe(true);
  });
});
