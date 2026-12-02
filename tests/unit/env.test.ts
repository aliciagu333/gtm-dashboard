import { describe, expect, it } from "vitest";
import {
  assertEnvConsistency,
  EnvMismatchError,
  PRODUCTION_IDENTITY,
} from "@/lib/env";

describe("env isolation (CC-17, BR-6)", () => {
  it("accepts a consistent production config", () => {
    expect(() =>
      assertEnvConsistency({
        appEnv: "production",
        siteOrigin: PRODUCTION_IDENTITY.siteOrigin,
        googleOAuthClientId: PRODUCTION_IDENTITY.googleOAuthClientId,
      }),
    ).not.toThrow();
  });

  it("accepts a consistent staging config", () => {
    expect(() =>
      assertEnvConsistency({
        appEnv: "staging",
        siteOrigin: "https://staging.example.com",
        googleOAuthClientId: "staging-client.apps.googleusercontent.com",
      }),
    ).not.toThrow();
  });

  it("rejects a staging build carrying the production OAuth client id", () => {
    try {
      assertEnvConsistency({
        appEnv: "staging",
        siteOrigin: "https://staging.example.com",
        googleOAuthClientId: PRODUCTION_IDENTITY.googleOAuthClientId,
      });
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(EnvMismatchError);
      expect((e as EnvMismatchError).field).toBe("googleOAuthClientId");
    }
  });

  it("rejects a production build on the wrong address", () => {
    expect(() =>
      assertEnvConsistency({
        appEnv: "production",
        siteOrigin: "https://preview.example.com",
        googleOAuthClientId: PRODUCTION_IDENTITY.googleOAuthClientId,
      }),
    ).toThrow(EnvMismatchError);
  });
});
