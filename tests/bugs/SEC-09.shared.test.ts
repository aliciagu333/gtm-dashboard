// SEC-09 (re-test at BP-32): strict schemas on every operation; extra role, workspace or approval
// fields make the whole op invalid.
import { describe, expect, it } from "vitest";
import { makeTeam, op } from "../support/team-keys";
import { mergeOps } from "@/lib/shared/merge";
import { PERMISSION_MAP } from "@/lib/permissions/map";

describe("SEC-09 strict op schemas", () => {
  it("every op type refuses an extra role / workspace_id / approved field", async () => {
    const team = await makeTeam();
    for (const row of PERMISSION_MAP as Array<{ op: string | null; cells: Record<string, string> }>) {
      if (!row.op || row.cells.owner !== "allow") continue;
      for (const extra of [{ role: "owner" }, { workspace_id: "other" }, { approved: true }]) {
        const { examplePayload } = await import("@/lib/shared/merge");
        const o = await op(team, "owner", row.op, { payload: { ...examplePayload(row.op), ...extra } });
        const r = await mergeOps({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs] }, [o]);
        expect(r.rejected.map((x: { reason: string }) => x.reason), `${row.op} ${JSON.stringify(extra)}`).toEqual(["schema"]);
      }
    }
  });
});
