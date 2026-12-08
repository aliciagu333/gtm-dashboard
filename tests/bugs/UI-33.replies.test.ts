// UI-33 re-test for BP-15 (home BP-12b): "Reply approved. Sends {time} their time" uses the
// recipient's time zone explicitly, whatever the browser's zone (no hydration flip).
import { describe, expect, it } from "vitest";
import { theirTimeLabel } from "@/lib/replies/cards";

describe("UI-33 reply send time in the recipient's zone", () => {
  it("formats with the recipient's zone, not the process zone", () => {
    const iso = "2026-12-08T14:00:00.000Z";
    const tokyo = theirTimeLabel(iso, "Asia/Tokyo");
    expect(tokyo).toMatch(/11(:00)?\s?pm/i);
    expect(tokyo).toMatch(/their time/);
    const ny = theirTimeLabel(iso, "America/New_York");
    expect(ny).toMatch(/9(:00)?\s?am/i);
    const saved = process.env.TZ;
    process.env.TZ = "Pacific/Auckland";
    try {
      expect(theirTimeLabel(iso, "Asia/Tokyo")).toBe(tokyo);
    } finally {
      process.env.TZ = saved;
    }
  });
});
