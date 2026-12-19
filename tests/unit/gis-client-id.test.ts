// D257: "Continue with Google" says why when the site has no real Google sign-in client ID.
import { describe, expect, it } from "vitest";
import { isRealClientId } from "@/lib/auth/gis";

describe("isRealClientId", () => {
  it("accepts a Google OAuth web client ID", () => {
    expect(isRealClientId("123456789012-abc123def456.apps.googleusercontent.com")).toBe(true);
  });
  it("refuses empty and the deploy file's placeholders", () => {
    for (const id of ["", "STAGING_GOOGLE_OAUTH_CLIENT_ID.apps.googleusercontent.com", "PRODUCTION_GOOGLE_OAUTH_CLIENT_ID.apps.googleusercontent.com"]) {
      expect(isRealClientId(id), id).toBe(false);
    }
  });
});
