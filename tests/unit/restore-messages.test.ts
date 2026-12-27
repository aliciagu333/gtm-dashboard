// D275: "Restore a version" says it worked only when it did.
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ closed: false, cut: false, error: new Error("copy did not open") }));
const reload = vi.hoisted(() => vi.fn());
vi.mock("@/lib/app/launch-view", () => ({
  databaseWasClosed: () => state.closed,
  restoreInBrowser: vi.fn(),
  restoreSafetyCopy: () => Promise.reject(state.error),
}));
vi.mock("@/lib/app/db-alone", () => ({ restoreWasCut: () => state.cut }));
vi.mock("@/lib/app/data-safety", () => ({ OTHER_TABS_MESSAGE: "other tabs", RESTORE_NOT_FINISHED: "not finished", reloadWithNote: reload }));
vi.mock("@/lib/backup/auto", () => ({ withBackupLock: (fn: () => Promise<unknown>) => fn() }));

import { restorePicked } from "@/lib/app/versions-view";

const run = () => restorePicked({} as Parameters<typeof restorePicked>[0], { id: "restore-1", createdAtMs: 0, where: "device" });

describe("Restore a version, when something fails", () => {
  beforeEach(() => {
    reload.mockClear();
    Object.assign(state, { closed: false, cut: false });
  });
  it("before anything was touched: says so and stays on the page", async () => {
    expect(await run()).toBe("not finished");
    expect(reload).not.toHaveBeenCalled();
  });
  it("half way: reloads, where the old work is put back, and says it didn't finish", async () => {
    Object.assign(state, { closed: true, cut: true });
    expect(await run()).toBeNull();
    expect(reload).toHaveBeenCalledWith("not finished");
  });
  it("after the version was in place: says it is back", async () => {
    state.closed = true;
    expect(await run()).toBeNull();
    expect(reload.mock.calls[0][0]).toMatch(/is back/);
  });
});
