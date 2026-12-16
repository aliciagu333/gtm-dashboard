// SEC-42 (home BP-32, re-scoped by D650): a removed member's operations are ignored by every device
// from the revocation point, even if their device keeps writing to its own log file.
import { describe, expect, it } from "vitest";
import { makeTeam, op, T0 } from "../support/team-keys";
import { issueCertificates, mergeOps } from "@/lib/shared/merge";

describe("SEC-42 removal takes effect at once", () => {
  it("ops after removal are rejected as revoked on any device", async () => {
    const team = await makeTeam();
    const v2 = await issueCertificates(team.keys.owner, { seq: 2, issuedAtMs: T0 + 10, members: team.members.filter((m) => m.role !== "member"), delegations: [] });
    const late = await op(team, "member", "account.update", { payload: { field: "notes", value: "x" }, atMs: T0 + 11 });
    for (const order of [[team.certs, v2], [v2, team.certs]]) {
      const r = await mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: order, initialState: { owners: { A1: "u-member" } } }, [late]);
      expect(r.rejected.map((x: { reason: string }) => x.reason)).toEqual(["revoked"]);
    }
  });
});
