// DB-65 (home BP-32, re-scoped by D650): invite expiry is a fixed 7 × 24 h from Drive's own created
// time, the same across a DST change; sign-off links (BP-33) use a fixed 30 × 24 h.
import { describe, expect, it } from "vitest";
import { INVITE_TTL_MS, inviteExpiresAt } from "@/lib/shared/invites";

describe("DB-65 fixed expiry across DST", () => {
  it("an invite created before the US DST change expires exactly 168 hours later", () => {
    const created = Date.parse("2026-10-30T16:00:00Z"); // 12:00 in New York, two days before DST ends
    expect(INVITE_TTL_MS).toBe(168 * 3_600_000);
    expect(inviteExpiresAt(created)).toBe(created + 168 * 3_600_000);
  });
});
