// UI-97: a Google access token expires mid-session. The app tracks expiry and, 5 minutes
// before, needs renewal ("Keep connected"); an operation handed an expired token returns a
// typed failure (never a silent 401, never a throw), so a backup waits instead of failing.
import { describe, it, expect } from "vitest";
import { needsRenewal, isExpiredToken, RENEW_BEFORE_MS, type GoogleToken } from "../../src/lib/auth/token";
import { DriveBackupStore } from "../../src/lib/backup/drive";

const NOW = 1_700_000_000_000;
const tok = (expiresAtMs: number): GoogleToken => ({ accessToken: "ya29.X", scopes: [], email: "f@example.com", expiresAtMs });

describe("UI-97 token expiry is tracked and never fails silently", () => {
  it("needs renewal in the last 5 minutes, not before", () => {
    const t = tok(NOW + 10 * 60_000);
    expect(needsRenewal(t, NOW)).toBe(false);
    expect(needsRenewal(t, NOW + 10 * 60_000 - RENEW_BEFORE_MS)).toBe(true);
    expect(isExpiredToken(t, NOW + 10 * 60_000)).toBe(true);
  });

  it("an upload with an expired token returns {ok:false, code:'token_expired'} and does not call Drive", () => {
    let calls = 0;
    const store = new DriveBackupStore({
      transport: () => {
        calls++;
        return { id: "drv_1" };
      },
      getToken: () => tok(NOW - 1000), // already expired
      nowMs: () => NOW,
    });
    return store.upload("backup-0001.enc", new Uint8Array([1, 2, 3])).then((r) => {
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe("token_expired");
      expect(calls).toBe(0);
    });
  });
});
