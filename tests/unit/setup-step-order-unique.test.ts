import { describe, expect, it } from "vitest";
import { KeyStore, memoryBackend } from "@/lib/ai/keystore";
import { createSetupApi } from "@/lib/app/setup-view";

// Every prompt's setup step registers into one registry, which refuses a taken order. A clash only
// shows up when two prompts' branches meet (BP-11 Legal and BP-16 Booking both took 90, D446), so
// build the real wizard's registry here.
describe("setup wizard registry", () => {
  it("registers every prompt's setup step with a distinct order", () => {
    const db = { query: async () => ({ rows: [] }) } as unknown as Parameters<typeof createSetupApi>[0];
    expect(() => createSetupApi(db, "00000000-0000-0000-0000-000000000000", null)).not.toThrow();
    const store = new KeyStore({ backend: memoryBackend() });
    expect(() => createSetupApi(db, "00000000-0000-0000-0000-000000000000", null, store)).not.toThrow();
  });
});
