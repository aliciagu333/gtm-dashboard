// SEC-14 re-test (home BP-33): no unsubscribe action happens on a GET. Browser-first (GC-D6 §0)
// the unsubscribe way is a mailto link and a STOP reply, so the footer carries no http(s) link a
// mail scanner's prefetch could fire.
import { describe, expect, it } from "vitest";
import { optOutFooter } from "@/lib/compliance/optout";
import { FOUNDER } from "../support/optout";

describe("SEC-14 no GET can unsubscribe (BP-13 re-test)", () => {
  it("the footer has the mailto unsubscribe and no http(s) unsubscribe link", () => {
    const f = optOutFooter(FOUNDER);
    expect(f).not.toMatch(/https?:\/\/\S*unsub/i);
    expect(f).toMatch(/mailto:\S+subject=unsubscribe/i);
  });
});
