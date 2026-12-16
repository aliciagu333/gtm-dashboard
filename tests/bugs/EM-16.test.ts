// EM-16 (BP-09): the approval hash covers the exact subject, body and recipients; any byte change
// gives APPROVAL_HASH_MISMATCH. BP-12a re-tests it inside canSend.
import { describe, expect, it } from "vitest";
import { sequenceContentHash, checkApprovalHash } from "@/lib/approval/hash";

const parts = (o: { subject?: string; body?: string; to?: string[] } = {}) => ({
  steps: [
    { stepNo: 1, channel: "email" as const, to: o.to ?? ["dana@brightwell.example.com"], subject: o.subject ?? "support onboarding", body: o.body ?? "Hi Dana,\n\nShort note.\n\nAvery" },
    { stepNo: 2, channel: "email" as const, to: ["dana@brightwell.example.com"], subject: "Re: support onboarding", body: "Hi Dana,\n\nOne more.\n\nAvery" },
  ],
});

describe("EM-16 the hash is bound to the bytes", () => {
  it("a one-character change anywhere is a mismatch; identical content matches", async () => {
    const approved = await sequenceContentHash(parts());
    expect(await checkApprovalHash({ approvedHash: approved, parts: parts() })).toEqual({ ok: true });
    for (const p of [parts({ subject: "Support onboarding" }), parts({ body: "Hi Dana,\n\nShort note!\n\nAvery" }), parts({ to: ["dana@brightwell.example.com", "x@brightwell.example.com"] })]) {
      expect(await checkApprovalHash({ approvedHash: approved, parts: p })).toEqual({ ok: false, code: "APPROVAL_HASH_MISMATCH" });
    }
  });

  it("step order is part of the content (no field confusion between steps)", async () => {
    const a = parts();
    const b = { steps: [...a.steps].reverse() };
    expect(await sequenceContentHash(b)).not.toBe(await sequenceContentHash(a));
    const joined = { steps: [{ ...a.steps[0], subject: "ab", body: "c" }] };
    const shifted = { steps: [{ ...a.steps[0], subject: "a", body: "bc" }] };
    expect(await sequenceContentHash(joined)).not.toBe(await sequenceContentHash(shifted));
  });
});
