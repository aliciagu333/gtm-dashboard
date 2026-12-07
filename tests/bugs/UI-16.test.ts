// UI-16 (BP-09): "Approving…" until the worker's typed result; on failure the card reverts to
// pending with the reason. Never "Approved" before the commit.
import { describe, expect, it } from "vitest";
import { createApproveCard } from "@/lib/approval/card-state";

describe("UI-16 no optimistic approval", () => {
  it("shows approving while the worker runs, then pending with 'This changed. Review again' on content_changed", async () => {
    let release: (v: { ok: false; code: string; message: string }) => void = () => {};
    const card = createApproveCard({ approve: () => new Promise((r) => (release = r)) });
    const p = card.press();
    expect(card.state.status).toBe("approving");
    release({ ok: false, code: "stale_version", message: "This changed. Review again" });
    await p;
    expect(card.state).toEqual({ status: "pending", message: "This changed. Review again" });
  });

  it("only a typed ok result makes the card approved, carrying the toast", async () => {
    const card = createApproveCard({ approve: async () => ({ ok: true as const, data: { toast: "Approved. First email Thursday 9:10 am their time to Jane Doe. Undo" } }) });
    await card.press();
    expect(card.state).toEqual({ status: "approved", message: "Approved. First email Thursday 9:10 am their time to Jane Doe. Undo" });
  });
});
