// AI-10 (BP-07): model output is validated strictly after the call; an out-of-range value is a
// validation failure that is logged, never clamped silently.
import { describe, expect, it } from "vitest";
import { parseWriterOutput } from "@/lib/agents/writer";
import { writerOutput } from "../support/drafting";

describe("AI-10 writer output out of range fails validation", () => {
  it("a negative day, an unknown channel or an extra field is rejected, not clamped", () => {
    for (const mutate of [
      (s: Record<string, unknown>) => (s.day = -3),
      (s: Record<string, unknown>) => (s.channel = "sms"),
      (s: Record<string, unknown>) => (s.approved = true),
      (s: Record<string, unknown>) => (s.cta_type = 7),
    ]) {
      const out = writerOutput({ mutate: (s, i) => i === 0 && mutate(s) });
      const r = parseWriterOutput(out);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.issues.length).toBeGreaterThan(0);
    }
    const ok = parseWriterOutput(writerOutput());
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.steps[0].day).toBe(0);
  });
});
