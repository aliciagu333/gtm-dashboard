// CC-32: seed/test data must never run against a non-local database.
import { describe, expect, it } from "vitest";
import { assertSeedEnvLocal, SeedEnvError } from "@/lib/seed-guard";

describe("CC-32 seed guard", () => {
  it("refuses a production-looking target", () => {
    expect(() => assertSeedEnvLocal("https://gtm-dashboard-df4.pages.dev")).toThrow(
      SeedEnvError,
    );
  });

  it("allows an explicit local target", () => {
    expect(() => assertSeedEnvLocal("memory://local")).not.toThrow();
    expect(() => assertSeedEnvLocal("http://localhost:5432")).not.toThrow();
  });
});
