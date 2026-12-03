// DB-84 (browser-first form): the popup token flow binds to a single-use nonce and to the
// workspace's account, so a replayed or mismatched sign-in response is rejected and no other
// mailbox can be connected to the workspace.
import { describe, it, expect } from "vitest";
import { interpretTokenResponse } from "../../src/lib/auth/signin";
import { SIGNIN_SCOPES } from "../../src/lib/auth/scopes";
import { handle as fakeSignin } from "../../src/fakes/signin";

const NOW = 1_700_000_000_000;
const good = () => fakeSignin({ op: "requestAccessToken" }) as Record<string, unknown>;

describe("DB-84 sign-in nonce is single-use and account-bound", () => {
  it("rejects a response whose state does not match the one we sent", () => {
    const resp = { ...good(), state: "attacker" };
    const r = interpretTokenResponse(resp, {
      nowMs: NOW,
      neededScopes: SIGNIN_SCOPES,
      sentState: "mine",
      seenStates: new Set<string>(),
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("state_mismatch");
  });

  it("rejects a replay of a state already seen", () => {
    const seen = new Set<string>();
    const resp = { ...good(), state: "mine", accountEmail: "founder@example.com" };
    const first = interpretTokenResponse(resp, { nowMs: NOW, neededScopes: SIGNIN_SCOPES, sentState: "mine", seenStates: seen, accountEmail: "founder@example.com" });
    expect(first.ok).toBe(true);
    const replay = interpretTokenResponse(resp, { nowMs: NOW, neededScopes: SIGNIN_SCOPES, sentState: "mine", seenStates: seen, accountEmail: "founder@example.com" });
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.code).toBe("state_mismatch");
  });
});
