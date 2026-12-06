import { describe, expect, it } from "vitest";
import { updateBannerState } from "@/lib/app/version";

// UI-95: an update arriving while the founder is editing never auto-reloads; the banner
// waits for their click so typing is kept.
describe("UI-95 no auto-reload during an edit", () => {
  it("never auto-reloads, whether or not the founder is editing", () => {
    expect(updateBannerState({ hasWaitingWorker: true, isEditing: true }).autoReload).toBe(false);
    expect(updateBannerState({ hasWaitingWorker: true, isEditing: false }).autoReload).toBe(false);
  });
  it("shows the banner when an update is waiting", () => {
    expect(updateBannerState({ hasWaitingWorker: true, isEditing: true }).show).toBe(true);
  });
});
