// EM-60 (home BP-12b): step 2 threads under step 1: In-Reply-To is step 1's stored Message-ID
// with its angle brackets, and the Gmail threadId is set.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, type GateWorld } from "../support/sched";
import { runSchedulerTick } from "@/lib/schedule/scheduler";
import { buildStepMessage } from "@/lib/send/message";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

async function dueAt(x: GateWorld, stepId: string, ms: number): Promise<void> {
  await x.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [stepId, ms]);
}

describe("EM-60 follow-ups stay in the thread", () => {
  it("In-Reply-To = step 1's Message-ID (with brackets) and threadId = step 1's thread", async () => {
    w = await zoneWorld("America/Los_Angeles");
    await dueAt(w, w.o.steps[0].id, w.rig.clock.now);
    await runSchedulerTick(w.rig.db, w.deps());
    const s1 = (await w.rig.db.query<{ m: string; t: string }>("select message_id as m, provider_thread_id as t from sends where step_id = $1", [w.o.steps[0].id])).rows[0];
    const b = await buildStepMessage(w.rig.db, { stepId: w.o.steps[1].id, nowMs: w.rig.clock.now });
    expect(b).toMatchObject({ ok: true, inReplyTo: s1.m, threadId: s1.t });
    expect(s1.m.startsWith("<") && s1.m.endsWith(">")).toBe(true);
  });
});
