// CC-17: works-locally-fails-in-CI — the env is validated at boot and fails fast
// with a named error when a required variable is missing.
import { describe, expect, it } from "vitest";
import { readPublicEnv, MissingEnvError } from "@/lib/env";

describe("CC-17 env schema fails fast", () => {
  it("throws a named error when NEXT_PUBLIC_APP_ENV is missing", () => {
    expect(() => readPublicEnv({})).toThrow(MissingEnvError);
  });

  it("parses a complete env source", () => {
    const cfg = readPublicEnv({
      NEXT_PUBLIC_APP_ENV: "staging",
      NEXT_PUBLIC_SITE_ORIGIN: "https://staging.example.com",
      NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID: "staging.apps.googleusercontent.com",
    });
    expect(cfg.appEnv).toBe("staging");
  });
});
