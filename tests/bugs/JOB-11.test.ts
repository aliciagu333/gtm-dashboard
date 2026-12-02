// JOB-11 (re-tested here): outside production, a send to a non-allowlisted
// recipient must be refused and routed to the sink — never a real prospect email.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  assertAllowedRecipient,
  RecipientNotAllowedError,
} from "@/lib/send-guard";
import { fixture } from "../support/helpers";

const allowlist = ["aliciagu333@gmail.com"];

describe("JOB-11 non-production recipient guard", () => {
  it("refuses a real prospect in staging", () => {
    const plant = JSON.parse(readFileSync(fixture("recipient-nonallow.json"), "utf8"));
    expect(() =>
      assertAllowedRecipient({ appEnv: "staging", to: plant.to, allowlist }),
    ).toThrow(RecipientNotAllowedError);
  });

  it("allows an allowlisted test address outside production", () => {
    expect(() =>
      assertAllowedRecipient({ appEnv: "staging", to: "aliciagu333@gmail.com", allowlist }),
    ).not.toThrow();
  });

  it("allows any recipient only in production", () => {
    expect(() =>
      assertAllowedRecipient({ appEnv: "production", to: "prospect@realcompany.example", allowlist }),
    ).not.toThrow();
  });
});
