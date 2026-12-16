// EM-43 re-test (home BP-11): every email carries a List-Unsubscribe mailto header plus a visible
// body line; the header is a bonus, the body line and the STOP net are the real opt-out (GC-D6 §0).
// BP-13 adds: the mailto the header names is one the keyword net recognises (subject unsubscribe).
import { describe, expect, it } from "vitest";
import { listUnsubscribeHeader, unsubscribeMailto, optOutFooter, OPT_OUT_LINE, UNSUBSCRIBE_SUBJECT, detectOptOut } from "@/lib/compliance/optout";
import { FOUNDER } from "../support/optout";

describe("EM-43 opt-out header and visible line (BP-13 re-test)", () => {
  it("header = <mailto>, footer has the visible line, and a reply to that mailto is an opt-out", () => {
    expect(listUnsubscribeHeader(FOUNDER)).toBe(`<${unsubscribeMailto(FOUNDER)}>`);
    expect(unsubscribeMailto(FOUNDER)).toContain(`subject=${UNSUBSCRIBE_SUBJECT}`);
    expect(optOutFooter(FOUNDER)).toContain(OPT_OUT_LINE);
    expect(detectOptOut({ subject: UNSUBSCRIBE_SUBJECT, body: "" }).optOut).toBe(true);
  });
});
