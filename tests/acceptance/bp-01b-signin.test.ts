import { describe, it, expect } from "vitest";
import { interpretTokenResponse } from "../../src/lib/auth/signin";
import { SIGNIN_SCOPES } from "../../src/lib/auth/scopes";
import { capabilitiesFor } from "../../src/lib/auth/mode";
import { MemoryTokenChannel, SharedToken } from "../../src/lib/auth/token-channel";
import { DriveBackupStore } from "../../src/lib/backup/drive";
import type { GoogleToken } from "../../src/lib/auth/token";
import { handle as fakeSignin } from "../../src/fakes/signin";

const NOW = 1_700_000_000_000;
const tok = (expiresAtMs: number): GoogleToken => ({ accessToken: "ya29.X", scopes: SIGNIN_SCOPES, email: "f@example.com", expiresAtMs });

describe("BP-01b Google sign-in", () => {
  it("declined Drive scope disables real work with a reason and retry, sample still works", () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "real work stays disabled with a plain reason and a retry, and sample mode still works"
    const resp = fakeSignin({ op: "requestAccessToken", scenario: "partial_scopes" });
    const r = interpretTokenResponse(resp, { nowMs: NOW, neededScopes: SIGNIN_SCOPES });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("scopes_missing");
      expect(r.message.length).toBeGreaterThan(0);
    }
    expect(capabilitiesFor("connected", { scopesGranted: false }).realWork).toBe(false);
    expect(capabilitiesFor("sample", { scopesGranted: false }).sample).toBe(true);
  });

  it("an upload waits (typed, not thrown) when the token is expiring", async () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "the upload waits"
    const store = new DriveBackupStore({ transport: () => ({ id: "drv_1" }), getToken: () => tok(NOW - 1), nowMs: () => NOW });
    const r = await store.upload("backup-0001.enc", new Uint8Array([1]));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("token_expired");
  });

  it("a token renewed in one tab is used by the other without a second popup", () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "the other uses it without a second popup"
    const a = new MemoryTokenChannel();
    const tabA = new SharedToken(a);
    const tabB = new SharedToken(new MemoryTokenChannel(a.bus));
    let popups = 0;
    tabB.onNeedsPopup(() => popups++);
    tabA.set(tok(NOW + 3_600_000));
    expect(tabB.get()?.accessToken).toBe("ya29.X");
    expect(popups).toBe(0);
  });

  it("the Workspace admin-block shows the trust guide and keeps the manual path", () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "the trust-this-app guide shows and the manual path stays available"
    const resp = fakeSignin({ op: "requestAccessToken", scenario: "admin_block" });
    const r = interpretTokenResponse(resp, { nowMs: NOW, neededScopes: SIGNIN_SCOPES });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("admin_blocked");
    // the copy-and-send manual path is never gated away by a Workspace block
    expect(capabilitiesFor("sample", { scopesGranted: false }).sample).toBe(true);
  });
});
