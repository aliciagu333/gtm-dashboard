// DB-19 (home BP-32, re-scoped by D650): the Viewer's view file never holds bodies, addresses or costs
// while redaction is on, whatever fields the snapshot grows later (allow-list, not deny-list).
import { describe, expect, it } from "vitest";
import { buildViewerView } from "@/lib/shared/view-file";

describe("DB-19 Viewer view is an allow-list", () => {
  it("an unknown new field on any record is left out of the Viewer's view", () => {
    const snap = {
      accounts: [{ id: "A1", name: "Acme", reasons: ["Why now: new VP"], stage: "meeting", newSecretField: "LEAK-1" }],
      drafts: [{ accountId: "A1", subject: "s", body: "LEAK-2", futureColumn: "LEAK-3" }],
      replies: [],
      kits: [],
      people: [{ id: "P1", email: "LEAK-4@acme.example", name: "Dana" }],
      costs: [],
    };
    const v = JSON.stringify(buildViewerView(snap, { redaction: true, canReadKits: false }));
    for (const s of ["LEAK-1", "LEAK-2", "LEAK-3", "LEAK-4"]) expect(v, s).not.toContain(s);
  });
});
