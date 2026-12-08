// BP-32 step 2 (e) and D653: 50,000 signed operations from four devices merge in under 5 s on the CI
// laptop profile. Only the merge is timed; building and signing the ops is setup. (tests/perf may read
// the clock, CC-25.)
import { describe, expect, it } from "vitest";
import { makeTeam, op, T0 } from "../support/team-keys";
import { mergeOps } from "@/lib/shared/merge";

describe("merge size (step 2 (e))", () => {
  it("50,000 ops merge in under 5 s and give the same state as a second merge of the same ops", { timeout: 300_000 }, async () => {
    const team = await makeTeam();
    const roles = ["owner", "admin", "member", "member"] as const;
    const ops = [];
    for (let i = 0; i < 50_000; i++) {
      const role = roles[i % 4];
      ops.push(await op(team, role, "account.update", { target: { kind: "account", id: `A${i % 500}` }, payload: { field: "notes", value: `v${i}` }, atMs: T0 + i }));
    }
    const owners = Object.fromEntries(Array.from({ length: 500 }, (_, i) => [`A${i}`, "u-member"]));
    const ctx = { pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs], initialState: { owners } };
    const start = performance.now();
    const r = await mergeOps(ctx, ops);
    const ms = performance.now() - start;
    expect(r.accepted).toHaveLength(50_000);
    expect(ms).toBeLessThan(5000);
    expect((await mergeOps(ctx, [...ops].reverse())).state).toEqual(r.state);
  });
});
