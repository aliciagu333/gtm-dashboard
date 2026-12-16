// DB-85 (home BP-33, re-scoped by D662): no token, cookie or stored session carries a workspace list;
// an agency member in 100 workspaces reads the list from Drive.
import { describe, expect, it } from "vitest";
import { interpretTokenResponse } from "../../src/lib/auth/signin";
import { workspaceListSource } from "@/lib/agency/workspaces";

describe("DB-85 no workspace list in tokens", () => {
  it("the token holds only access token, scopes, email and expiry; the list comes from Drive", () => {
    const r = interpretTokenResponse({ access_token: "t", scope: "", expires_in: 3600, email: "a@x.example", workspaces: Array.from({ length: 100 }, (_, i) => `ws${i}`) }, { nowMs: 1, neededScopes: [] });
    expect(r.ok).toBe(true);
    expect(Object.keys((r as { token: object }).token).sort()).toEqual(["accessToken", "email", "expiresAtMs", "scopes"]);
    expect(workspaceListSource()).toBe("drive");
  });
});
