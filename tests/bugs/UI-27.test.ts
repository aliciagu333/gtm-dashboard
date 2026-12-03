// UI-27: two tabs must not fight over the Google token. When one tab renews it, the other
// uses the renewed token without opening a second popup. A shared in-memory channel models
// BroadcastChannel; both tabs subscribe to the same channel.
import { describe, it, expect } from "vitest";
import { MemoryTokenChannel, SharedToken } from "../../src/lib/auth/token-channel";
import type { GoogleToken } from "../../src/lib/auth/token";

const NOW = 1_700_000_000_000;
function token(suffix: string): GoogleToken {
  return { accessToken: "ya29." + suffix, scopes: [], email: "founder@example.com", expiresAtMs: NOW + 3_600_000 };
}

describe("UI-27 one renewal is shared across tabs (no second popup)", () => {
  it("a token set in tab A is visible in tab B without a new request", () => {
    const channel = new MemoryTokenChannel();
    const tabA = new SharedToken(channel);
    const tabB = new SharedToken(new MemoryTokenChannel(channel.bus));

    let popupsInB = 0;
    tabB.onNeedsPopup(() => popupsInB++);

    tabA.set(token("renewed"));

    expect(tabB.get()?.accessToken).toBe("ya29.renewed");
    expect(popupsInB).toBe(0);
  });
});
