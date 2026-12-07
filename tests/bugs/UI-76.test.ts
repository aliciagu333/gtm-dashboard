// UI-76 (BP-18): stage changes never need dragging (WCAG 2.5.7). The board's keyboard handler moves
// the focused card with "Move to…" chosen by keys; the action is the same one the menu calls.
import { describe, expect, it } from "vitest";
import { createBoardKeys } from "@/lib/pipeline/keys";

describe("UI-76 keyboard and menu moves", () => {
  it("M opens Move to…, arrows pick, Enter moves the focused card once", () => {
    const moves: Array<{ dealId: string; toStage: string }> = [];
    const h = createBoardKeys({ focusedDeal: () => ({ id: "d1", stage: "qualified" }), move: (dealId, toStage) => void moves.push({ dealId, toStage }) });
    h({ key: "m" });
    h({ key: "ArrowDown" });
    h({ key: "Enter" });
    expect(moves).toEqual([{ dealId: "d1", toStage: "evaluation" }]);
    h({ key: "Enter" });
    expect(moves).toHaveLength(1);
  });

  it("Escape closes the menu without moving", () => {
    const moves: unknown[] = [];
    const h = createBoardKeys({ focusedDeal: () => ({ id: "d1", stage: "qualified" }), move: () => void moves.push(1) });
    h({ key: "m" });
    h({ key: "Escape" });
    h({ key: "Enter" });
    expect(moves).toEqual([]);
  });
});
