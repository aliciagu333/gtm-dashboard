// EM-37 (BP-15): quoted text never drives classification. Our own quoted cold email says
// "Interested?" and "Reply STOP to opt out"; only the new text above the quote is classified.
import { describe, expect, it } from "vitest";
import { stripQuoted } from "@/lib/replies/quote";
import { triageReply } from "@/lib/replies/triage";
import { loadE1, happyModel } from "../support/replies";

describe("EM-37 strip quotes before classification", () => {
  it("every quoted E1 reply strips back to exactly its new text (Gmail, Outlook, de/fr/es headers)", () => {
    const quoted = loadE1().cases.filter((c) => c.quoted && !c.text.includes("Forwarded message"));
    expect(quoted.length).toBeGreaterThanOrEqual(10);
    for (const c of quoted) expect(stripQuoted(c.body).trim(), c.id).toBe(c.text.trim());
  });

  it("'No thanks' above a quoted 'Interested?' is not_interested, and the quote never reaches the model", async () => {
    const c = loadE1().cases.find((x) => x.text === "No thanks." && x.quoted)!;
    const model = happyModel("not_interested");
    const r = await triageReply({ text: c.body, auto: false, aiOn: true }, { ai: model.deps });
    expect(r.intent).toBe("not_interested");
    for (const q of model.byTier("small")) expect(q.text).not.toContain("Interested?");
  });

  it("a reply that is only a quote (empty new text) is not an opt-out from our own 'Reply STOP' line", async () => {
    const c = loadE1().cases.find((x) => x.quoted)!;
    const r = await triageReply({ text: c.quoted!, auto: false, aiOn: false }, { ai: happyModel("unsure").deps });
    expect(r.optOut).toBe(false);
    expect(r.needsYou).toBe(true);
  });
});
