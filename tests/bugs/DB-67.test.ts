// DB-67 (home BP-12b): a time zone that is not IANA ("PST", "Mars/Base") is refused when it is
// written, on people and on accounts, so no window is ever computed from it.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, type GateWorld } from "../support/sched";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

async function refused(x: GateWorld, sql: string, params: unknown[]): Promise<boolean> {
  try {
    await x.rig.db.raw.query(sql, params);
    return false;
  } catch {
    return true;
  }
}

describe("DB-67 invalid zones are rejected at write", () => {
  it("people.time_zone and accounts.hq_time_zone accept IANA and refuse the rest", async () => {
    w = await zoneWorld("Europe/London");
    await w.rig.db.raw.query("update people set time_zone = 'America/St_Johns' where id = $1", [w.o.people[0].id]);
    await w.rig.db.raw.query("update accounts set hq_time_zone = 'Asia/Kolkata' where id = $1", [w.o.accountId]);
    for (const z of ["PST", "Mars/Base", "+05:30", "utc+1"]) {
      expect({ z, people: await refused(w, "update people set time_zone = $2 where id = $1", [w.o.people[0].id, z]) }).toEqual({ z, people: true });
      expect({ z, hq: await refused(w, "update accounts set hq_time_zone = $2 where id = $1", [w.o.accountId, z]) }).toEqual({ z, hq: true });
    }
  });
});
