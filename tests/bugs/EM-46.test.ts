// EM-46 (BP-13): bounces are captured. The reply check's bounce search includes mailer-daemon and
// postmaster in Inbox and Spam, and the setup check reports capture BAD when the test DSN has not
// arrived within 15 minutes.
import { describe, expect, it } from "vitest";
import { bounceSearchQuery, bounceCaptureStatus } from "@/lib/bounces/read";
import { MIN, T0 } from "../support/optout";

describe("EM-46 bounce capture", () => {
  it("the search finds daemon and postmaster bounces, Spam included", () => {
    const q = bounceSearchQuery(T0);
    expect(q).toMatch(/from:mailer-daemon/i);
    expect(q).toMatch(/from:postmaster/i);
    expect(q).toMatch(/in:spam|in:anywhere/i);
  });
  it("no test DSN after 15 min → bad; before → pending; seen → ok", () => {
    expect(bounceCaptureStatus({ testSentAtMs: T0, dsnSeenAtMs: null, nowMs: T0 + 14 * MIN })).toBe("pending");
    expect(bounceCaptureStatus({ testSentAtMs: T0, dsnSeenAtMs: null, nowMs: T0 + 15 * MIN })).toBe("bad");
    expect(bounceCaptureStatus({ testSentAtMs: T0, dsnSeenAtMs: T0 + 3 * MIN, nowMs: T0 + 20 * MIN })).toBe("ok");
  });
});
