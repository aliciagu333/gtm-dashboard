import { describe, expect, it } from "vitest";
import { UndoController } from "@/lib/ui/undo";

// F-X-04: a reversible action registers an undo handler and writes an audit row; the
// activity log shows the caller's visible actions; "too late" (irreversible) makes no change.
function make() {
  const audit: { action: string; subject?: string; atMs: number }[] = [];
  let now = 1000;
  const c = new UndoController({ nowMs: () => now, writeAudit: (a) => void audit.push(a) });
  return { c, audit, tick: () => (now += 1) };
}

describe("undo framework + activity log (F-X-04)", () => {
  it("performs a reversible action, writes an audit row, and can undo it", async () => {
    const { c, audit } = make();
    let state = "unread";
    await c.perform({
      action: "mark_read",
      subject: "demo-1",
      apply: () => void (state = "read"),
      revert: () => void (state = "unread"),
    });
    expect(state).toBe("read");
    expect(c.canUndo()).toBe(true);
    expect(audit.some((a) => a.action === "mark_read")).toBe(true);

    const undone = await c.undo();
    expect(undone).toBe(true);
    expect(state).toBe("unread");
    // both the action and the undo appear in the activity log
    const actions = c.activity().map((e) => e.action);
    expect(actions).toContain("mark_read");
    expect(actions).toContain("undo");
    expect(audit.some((a) => a.action === "undo")).toBe(true);
  });

  it("refuses to undo an irreversible action and changes nothing", async () => {
    const { c } = make();
    let state = "sent";
    await c.perform({
      action: "send",
      apply: () => void (state = "sent"),
      revert: () => void (state = "unsent"),
      reversible: false,
    });
    expect(c.canUndo()).toBe(false);
    const undone = await c.undo();
    expect(undone).toBe(false);
    expect(state).toBe("sent");
  });
});
