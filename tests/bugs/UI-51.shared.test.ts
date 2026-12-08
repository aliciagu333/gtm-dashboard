// UI-51 (re-test at BP-32): an approval carries the content hash, so a draft another person edited is
// re-approved, never approved in its old version.
import { describe, expect, it } from "vitest";
import { makeTeam, op, T0 } from "../support/team-keys";
import { mergeOps } from "@/lib/shared/merge";

describe("UI-51 approval binds to the content hash", () => {
  it("the Owner's approval of h1 after a Member's edit to h2 is stale; approving h2 works", async () => {
    const team = await makeTeam();
    const ctx = { pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs], initialState: { owners: { A1: "u-member" } } };
    const edit = await op(team, "member", "draft.edit", { target: { kind: "sequence", id: "S1" }, payload: { body: "v2", contentHash: "h2" }, atMs: T0 + 1 });
    const stale = await op(team, "owner", "sequence.approve", { target: { kind: "sequence", id: "S1" }, payload: { contentHash: "h1" }, atMs: T0 + 2 });
    const fresh = await op(team, "owner", "sequence.approve", { target: { kind: "sequence", id: "S1" }, payload: { contentHash: "h2" }, atMs: T0 + 3 });
    const r = await mergeOps(ctx, [edit, stale, fresh]);
    expect(r.accepted).toEqual([edit, fresh]);
  });
});
