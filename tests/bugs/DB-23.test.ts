// DB-23 (home BP-32, also BP-33; re-scoped by D650): merge rules are one allow-list per operation type,
// so no rule can widen another; an op type the map does not know is refused.
import { describe, expect, it } from "vitest";
import { makeTeam, op } from "../support/team-keys";
import { mergeOps } from "@/lib/shared/merge";
import { PERMISSION_MAP } from "@/lib/permissions/map";

describe("DB-23 one allow-list per operation", () => {
  it("each op type appears in exactly one map row, and unknown op types are refused for every role", async () => {
    const ops = (PERMISSION_MAP as Array<{ op: string | null }>).map((r) => r.op).filter(Boolean);
    expect(new Set(ops).size).toBe(ops.length);
    const team = await makeTeam();
    for (const role of ["owner", "admin", "member", "viewer"] as const) {
      const r = await mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs] }, [await op(team, role, "made.up_operation", { payload: {} })]);
      expect(r.accepted, role).toHaveLength(0);
    }
  });
});
