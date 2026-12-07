// EM-47 (BP-13): classify on the enhanced status code plus Action. 5.1.x → hard (address invalid);
// 5.7.x → policy/reputation (counts toward domain health, the person stays valid); 5.2.2 mailbox
// full → soft (not invalid, never retried); 4.x.x with Action delayed → no change.
import { describe, expect, it } from "vitest";
import { parseBounce, classifyBounce } from "@/lib/bounces/classify";
import { dsn } from "../support/optout";

const c = (status: string, action = "failed") => classifyBounce(parseBounce(dsn({ messageId: "<m1@lane-labs.example>", to: "jo@acme.example", status, action })));

describe("EM-47 hard/soft classification from DSN fixtures", () => {
  it("5.1.1 user unknown is hard and invalidates the address", () => {
    expect(c("5.1.1")).toMatchObject({ kind: "hard", invalidatesAddress: true, countsAsBounce: true, retry: false });
  });
  it("5.7.26 DMARC is a policy block: counts toward health, never invalidates the person", () => {
    expect(c("5.7.26")).toMatchObject({ kind: "policy", invalidatesAddress: false, countsAsBounce: true, retry: false });
  });
  it("5.2.2 mailbox full is soft: not invalid, never retried", () => {
    expect(c("5.2.2")).toMatchObject({ kind: "soft", invalidatesAddress: false, retry: false });
  });
  it("4.4.7 delayed changes nothing", () => {
    expect(c("4.4.7", "delayed")).toMatchObject({ kind: "delayed", invalidatesAddress: false, countsAsBounce: false, retry: false });
  });
});
