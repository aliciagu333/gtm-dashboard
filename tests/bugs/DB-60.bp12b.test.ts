// DB-60 re-test for BP-12b (home BP-01a): the scheduling columns are timestamptz.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, type GateWorld } from "../support/sched";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("DB-60 BP-12b instants are timestamptz", () => {
  it("scheduled_for, sent_at and the pause times have time zones", async () => {
    w = await zoneWorld("America/Los_Angeles");
    const r = await w.rig.db.query<{ t: string; c: string; d: string }>(
      `select table_name as t, column_name as c, data_type as d from information_schema.columns
       where (table_name, column_name) in (('sequence_steps','scheduled_for'), ('sequence_steps','sent_at'), ('workspaces','paused_at'), ('sends','attempted_at'))`,
    );
    expect(r.rows.length).toBe(4);
    for (const x of r.rows) expect(x).toMatchObject({ d: "timestamp with time zone" });
    const naive = await w.rig.db.query<{ n: number }>("select count(*)::int as n from information_schema.columns where table_schema = 'public' and data_type = 'timestamp without time zone'");
    expect(naive.rows[0].n).toBe(0);
  });
});
