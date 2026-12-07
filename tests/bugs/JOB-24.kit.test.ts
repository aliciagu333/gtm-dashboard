// JOB-24 (re-test at BP-17): the kit header shows the meeting in the founder's zone and the
// attendee's local time from the stored UTC instant and zone.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, scriptedAgents } from "../support/drafting";
import { approverCtx } from "../support/approval";
import { seedMeeting, kitOutput } from "../support/meetings";
import { buildKit, getKit } from "@/lib/meetings/kit";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-24 kit times", () => {
  it("London attendee, Los Angeles founder: both times right", async () => {
    db = await openMemoryDb();
    const m = await seedMeeting(db, { startsAtMs: Date.parse("2026-12-15T15:00:00Z") });
    await db.query("update meetings set attendee_tz = 'Europe/London' where id = $1", [m.meetingId]);
    const { call } = scriptedAgents({ meeting_kit: [kitOutput({ claimId: m.claimId })] });
    await buildKit(db, approverCtx(m.ws), { meetingId: m.meetingId, kind: "discovery", call, research: async () => ({ ok: true as const, claims: [] }), nowMs: T0 });
    const kit = await getKit(db, m.ws, m.meetingId, { founderZone: "America/Los_Angeles" });
    expect(kit.when.founder).toBe("Tuesday 15 Dec, 7:00 am");
    expect(kit.when.attendee).toBe("3:00 pm London time");
  });
});
