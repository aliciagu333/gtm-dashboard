// DB-07 (home BP-32, re-scoped by D650): a demoted member's operations are refused from the moment the
// Owner's newer certificate list takes effect; nothing reads a stale role.
import { describe, expect, it } from "vitest";
import { makeTeam, op, T0 } from "../support/team-keys";
import { issueCertificates, mergeOps } from "@/lib/shared/merge";

describe("DB-07 stale role", () => {
  it("an Admin demoted to Viewer cannot edit segments after the new certificates", async () => {
    const team = await makeTeam();
    const v2 = await issueCertificates(team.keys.owner, { seq: 2, issuedAtMs: T0 + 10, members: team.members.map((m) => (m.role === "admin" ? { ...m, role: "viewer" as const } : m)), delegations: [] });
    const ok = await op(team, "admin", "segment.edit", { target: { kind: "segment", id: "S1" }, atMs: T0 + 5 });
    const late = await op(team, "admin", "segment.edit", { target: { kind: "segment", id: "S1" }, atMs: T0 + 11 });
    const r = await mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs, v2] }, [ok, late]);
    expect(r.accepted).toEqual([ok]);
  });
});
