// UI-09 (home BP-32, re-scoped by D650): hiding a button is not the boundary. A Member or Viewer calling
// the approve action directly is refused by the action wrapper, and their approve op by the merge.
import { describe, expect, it } from "vitest";
import { makeTeam, op } from "../support/team-keys";
import { mergeOps } from "@/lib/shared/merge";
import { canDo } from "@/lib/permissions/map";

describe("UI-09 direct calls are refused for every non-Owner role", () => {
  it("canDo and the merge both refuse sequence.approve for admin, member and viewer", async () => {
    const team = await makeTeam();
    for (const role of ["admin", "member", "viewer"] as const) {
      expect(canDo(role, "sequence.approve", { owned: true, delegations: ["keep_undo", "proposals", "unverified_ack"] }).ok, role).toBe(false);
      const r = await mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs] }, [await op(team, role, "sequence.approve")]);
      expect(r.accepted, role).toHaveLength(0);
    }
    expect(canDo("owner", "sequence.approve", { owned: false, delegations: [] }).ok).toBe(true);
  });
});
