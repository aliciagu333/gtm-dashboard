import { describe, expect, it } from "vitest";
import {
  compareSchema,
  shouldGoReadOnly,
  updateBannerState,
  NEW_VERSION_MESSAGE,
  UPDATE_READY_MESSAGE,
} from "@/lib/app/version";

// UI-94 / UI-95 + ARCHITECTURE_V2_INTEGRITY §8: never auto-reload; an old tab that
// sees a newer schema goes read-only and asks to reload; an update while editing waits.
describe("safe updates (UI-94, UI-95)", () => {
  it("compares schema versions", () => {
    expect(compareSchema(3, 3)).toBe("same");
    expect(compareSchema(3, 4)).toBe("older"); // this tab is older than what it observed
    expect(compareSchema(4, 3)).toBe("newer");
  });

  it("an old tab that observes a newer schema goes read-only", () => {
    expect(shouldGoReadOnly(3, 4)).toBe(true);
    expect(shouldGoReadOnly(4, 4)).toBe(false);
    expect(shouldGoReadOnly(4, 3)).toBe(false);
  });

  it("never auto-reloads, even when a worker is waiting; the banner waits while editing", () => {
    expect(updateBannerState({ hasWaitingWorker: true, isEditing: false })).toEqual({ show: true, autoReload: false });
    expect(updateBannerState({ hasWaitingWorker: true, isEditing: true })).toEqual({ show: true, autoReload: false });
    expect(updateBannerState({ hasWaitingWorker: false, isEditing: false })).toEqual({ show: false, autoReload: false });
  });

  it("uses plain banner wording", () => {
    expect(NEW_VERSION_MESSAGE).toMatch(/new version is ready\. reload/i);
    expect(UPDATE_READY_MESSAGE).toMatch(/back up/i);
  });
});
