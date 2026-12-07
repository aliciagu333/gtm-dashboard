// BP-12a tests-first (tests-ahead draft, D451): canSend wired in front of the BP-03e outbox,
// the send_unknown "Send again" through the gate, and the races: two tabs and two devices for the
// last slot, plus the 10,000-run reservation property (DB-30, DB-114, GC-B6, D450).
//
// Module API these tests fix (BP-12a):
//   @/lib/send/dispatch  sendStep(db, { stepId }, deps) -> BP-03e SendOutcome | { result: "held"; check: GateCheck; reason }
//                          canSend, then reserveSlot, then the BP-03e outbox (queueSend with the step, processSend).
//                          The sends row carries step_id; a gate or cap hold leaves no sends row and no counter.
//                        decideUnknownSend(db, ctx, { sendId, choice: "sent" | "send_again" }, deps) -> ActionResult
//                          "send_again" runs canSend first and is refused with the gate's reason when it fails.
//   @/lib/send/caps      reservePure(state: CapState, mailboxId) -> { ok: true; state } | { ok: false; scope: "mailbox" | "domain"; state }
//                          CapState = { mailboxes: Record<id, { domain; cap; count }>; domains: Record<domain, { cap; count }> }
import { describe, it, expect, afterEach } from "vitest";
import fc from "fast-check";
import { gateWorld, setCount, getCount, addMailbox, setRamp, seedPassingDomain, lease, session, TODAY, FOUNDER_DOMAIN, OTHER_DEVICE, DEVICE, type GateWorld } from "../support/gate";
import { snapshot, reopen, type Db } from "../support/db";
import { ownerCtx, idem, type StepSeed } from "../support/outreach";
import { sendStep, decideUnknownSend } from "@/lib/send/dispatch";
import { reservePure, reserveSlot, rampCap, type CapState } from "@/lib/send/caps";
import { GATE_REASONS } from "@/lib/send/gate";
import { reconcileSends, getSend } from "@/lib/send/outbox";
import { GmailAdapter } from "@/lib/mail/gmail";
import type { FakeHttpRequest } from "@/fakes/gmail";

let w: GateWorld | null = null;
let other: Db | null = null;
afterEach(async () => {
  await other?.close();
  await w?.rig.db.close();
  other = null;
  w = null;
});

const two: StepSeed[] = [
  { channel: "email", dayOffset: 0, person: 0 },
  { channel: "email", dayOffset: 0, person: 1 },
];
const twoPeople = [{ email: "dana@example.com" }, { email: "lee@example.com" }];

async function sendIdOf(db: Db, stepId: string): Promise<string> {
  const r = await db.query<{ id: string }>("select id from sends where step_id = $1", [stepId]);
  expect(r.rows.length).toBe(1);
  return r.rows[0].id;
}

describe("BP-12a canSend in front of the BP-03e outbox (GC-B6 re-test)", () => {
  it("Gmail accepts and the tab closes before saving: through the gate exactly one email exists and reconcile marks it sent", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Given Gmail accepts and the tab closes before saving Then, through the gate, exactly one email exists and BP-03e's reconcile marks it sent (GC-B6 re-test)"
    w = await gateWorld();
    w.rig.fake.failNext("messages.send", { kind: "accept_then_throw" });
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "send_unknown" });
    // The next pass through the gate never sends it again.
    const again = await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    expect(again.result).not.toBe("sent");
    await reconcileSends(w.rig.db, w.rig.gmail, { nowMs: w.rig.clock.now + 60_000 });
    const row = await getSend(w.rig.db, await sendIdOf(w.rig.db, w.o.steps[0].id));
    expect(row.status).toBe("sent");
    expect(w.rig.fake.sendCount()).toBe(1);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(1);
  });

  it("a gate hold writes no sends row and takes no slot", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "any failed or UNKNOWN check keeps the item unsent with a named reason (fail closed, BR-10)"
    w = await gateWorld();
    await w.rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'owner'");
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toEqual({ result: "held", check: "pauses", reason: GATE_REASONS.pauses });
    const n = await w.rig.db.query<{ n: number }>("select count(*)::int as n from sends where step_id = $1", [w.o.steps[0].id]);
    expect(n.rows[0].n).toBe(0);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(0);
  });

  it("\"Send again\" on a send_unknown email is refused while canSend fails, and allowed once it passes", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "\"Send again\" on a send_unknown card is refused when canSend fails"
    w = await gateWorld();
    w.rig.fake.failNext("messages.send", { kind: "throw" });
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "send_unknown" });
    const sendId = await sendIdOf(w.rig.db, w.o.steps[0].id);
    const ctx = await ownerCtx(w.rig.db);
    await w.rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'kill'");
    const refused = await decideUnknownSend(w.rig.db, ctx, { sendId, choice: "send_again" }, w.deps());
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.message).toBe(GATE_REASONS.kill_switch);
    expect((await getSend(w.rig.db, sendId)).status).toBe("send_unknown");
    expect(w.rig.fake.sendCount()).toBe(0);

    await w.rig.db.raw.query("update workspaces set paused_at = null, paused_reason = null");
    const allowed = await decideUnknownSend(w.rig.db, ctx, { sendId, choice: "send_again" }, w.deps());
    expect(allowed.ok).toBe(true);
  });

  it("a pause arriving after canSend passed but before the Gmail call still stops the send", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "a pause arriving between reservation and the Gmail call"
    w = await gateWorld();
    const rig = w.rig;
    // Pause lands on the first Gmail read (the fresh reply check), i.e. after the gate passed
    // and before the one Gmail send call.
    const fakeTransport = rig.fake.transport();
    let paused = false;
    const deps = w.deps({
      gmail: new GmailAdapter({
        transport: async (req: FakeHttpRequest) => {
          if (!paused && req.method === "GET") {
            paused = true;
            await rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'owner'");
          }
          return fakeTransport(req);
        },
        getToken: () => rig.token,
        nowMs: () => rig.clock.now,
      }),
    });
    const r = await sendStep(rig.db, { stepId: w.o.steps[0].id }, deps);
    expect(r.result).not.toBe("sent");
    expect(rig.fake.sendCount()).toBe(0);
    // The slot it reserved is given back.
    expect(await getCount(rig, "mailbox", rig.mailboxId, TODAY)).toBe(0);
  });
});

describe("BP-12a races: two tabs and two devices (DB-30, DB-114)", () => {
  it("two tabs racing the same step: exactly one email", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Given two tabs and two simulated devices racing for the last slot of the day Then exactly one send happens (DB-30, DB-114)"
    w = await gateWorld();
    const [a, b] = await Promise.all([sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps()), sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())]);
    expect([a.result, b.result].filter((x) => x === "sent").length).toBe(1);
    expect(w.rig.fake.sendCount()).toBe(1);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(1);
  });

  it("two tabs racing two steps for the last slot of the day: exactly one sends, the other waits at the cap", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Given two tabs and two simulated devices racing for the last slot of the day Then exactly one send happens (DB-30, DB-114)"
    w = await gateWorld({ people: twoPeople, steps: two });
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 9);
    const rs = await Promise.all(w.o.steps.map((s) => sendStep(w!.rig.db, { stepId: s.id }, w!.deps())));
    expect(rs.filter((r) => r.result === "sent").length).toBe(1);
    expect(rs.filter((r) => r.result === "held" && "check" in r && r.check === "cap").length).toBe(1);
    expect(w.rig.fake.sendCount()).toBe(1);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(10);
  });

  it("two simulated devices due to send the same step: only the lock holder sends, exactly one email exists", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Only the device holding the sending lock (BP-01b) sends"
    w = await gateWorld();
    // Device B opened from a backup of device A: same rows, its own database, the same Gmail.
    other = await reopen(await snapshot(w.rig.db));
    const depsB = w.deps({ deviceId: OTHER_DEVICE, lease: lease(DEVICE, w.rig.clock.now), session: session(w.rig.clock.now, OTHER_DEVICE) });
    const [a, b] = await Promise.all([sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps()), sendStep(other, { stepId: w.o.steps[0].id }, depsB)]);
    expect(a).toMatchObject({ result: "sent" });
    expect(b).toMatchObject({ result: "held", check: "sending_device" });
    expect(w.rig.fake.sendCount()).toBe(1);
  });

  it("a backup going stale mid-session stops the next send at the device check", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "a backup going stale mid-session"
    w = await gateWorld({ people: twoPeople, steps: two });
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "sent" });
    const stale = { lastVerifiedAtMs: w.rig.clock.now - 24 * 3_600_000 - 1, pendingUpload: false };
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[1].id }, w.deps({ backup: stale }))).toMatchObject({ result: "held", check: "sending_device" });
    expect(w.rig.fake.sendCount()).toBe(1);
  });
});

// ---- The reservation property (DB-30, CC-04, D450) ----

interface Scenario {
  mailboxes: Array<{ domain: number; cleanDays: number; lowered: number }>;
  domainCaps: number[];
  ops: number[]; // mailbox index per reservation attempt, in arrival order across tabs
}

const scenario: fc.Arbitrary<Scenario> = fc
  .record({
    domainCaps: fc.array(fc.integer({ min: 0, max: 30 }), { minLength: 1, maxLength: 3 }),
    mailboxes: fc.array(fc.record({ domain: fc.nat(), cleanDays: fc.integer({ min: 0, max: 40 }), lowered: fc.nat({ max: 30 }) }), { minLength: 1, maxLength: 4 }),
    ops: fc.array(fc.nat(), { minLength: 1, maxLength: 50 }),
  })
  .map((s) => ({
    domainCaps: s.domainCaps,
    mailboxes: s.mailboxes.map((m) => ({ ...m, domain: m.domain % s.domainCaps.length })),
    ops: s.ops.map((o) => o % s.mailboxes.length),
  }));

function initial(s: Scenario): CapState {
  const state: CapState = { mailboxes: {}, domains: {} };
  s.domainCaps.forEach((cap, d) => (state.domains[`d${d}.example`] = { cap, count: 0 }));
  s.mailboxes.forEach((m, i) => (state.mailboxes[`m${i}`] = { domain: `d${m.domain}.example`, cap: Math.min(m.lowered, rampCap(m.cleanDays)), count: 0 }));
  return state;
}

describe("BP-12a reservation property (DB-30, CC-04)", () => {
  it(
    "10,000 random workloads against the pure reservation: no mailbox, domain, ramp or 30 cap is ever exceeded, and no slot is refused while both have room",
    { timeout: 120_000 },
    () => {
      // @spec: prompts/BP-12a-send-gate-outbox.md "The 10,000 runs go against the pure reservation function"
      fc.assert(
        fc.property(scenario, (s) => {
          let state = initial(s);
          for (const i of s.ops) {
            const id = `m${i}`;
            const m = state.mailboxes[id];
            const d = state.domains[m.domain];
            const room = m.count < m.cap && d.count < d.cap;
            const r = reservePure(state, id);
            if (r.ok !== room) return false;
            if (!r.ok && r.scope !== (m.count >= m.cap ? "mailbox" : "domain")) return false;
            state = r.state;
            for (const [k, mm] of Object.entries(state.mailboxes)) {
              const spec = s.mailboxes[Number(k.slice(1))];
              if (mm.count > mm.cap || mm.count > 30 || mm.count > rampCap(spec.cleanDays)) return false;
            }
            for (const dd of Object.values(state.domains)) if (dd.count > dd.cap || dd.count > 30) return false;
          }
          return true;
        }),
        { numRuns: 10_000 },
      );
    },
  );

  it(
    "the same workloads against the real PGlite counters, two tabs at once, in batches of at least 500: totals match the pure model and no cap is broken",
    { timeout: 240_000 },
    async () => {
      // @spec: prompts/BP-12a-send-gate-outbox.md "the same sequences against the real PGlite counters in batches of at least 500, with the test timeout declared in the test so it cannot flake under full-ladder load (D450)"
      const samples = fc.sample(scenario, { numRuns: 3, seed: 1207 });
      for (const s of samples) {
        w = await gateWorld();
        const rig = w.rig;
        const ids: string[] = [];
        for (const [d, cap] of s.domainCaps.entries()) {
          await seedPassingDomain(rig, `d${d}.example`);
          await rig.db.raw.query("update sending_domains set daily_cap = $2 where domain = $1", [`d${d}.example`, cap]);
        }
        for (const [i, m] of s.mailboxes.entries()) {
          const id = await addMailbox(rig, `box${i}@d${m.domain}.example`, { cleanDays: m.cleanDays });
          await setRamp(rig, m.cleanDays, id);
          await rig.db.raw.query("update mailboxes set daily_cap = least(daily_cap, $2) where id = $1", [id, m.lowered]);
          ids.push(id);
        }
        // Stretch the workload to ≥ 500 attempts by repeating it, then split it over two tabs.
        const ops: number[] = [];
        while (ops.length < 500) ops.push(...s.ops);
        const tabA = ops.filter((_, k) => k % 2 === 0);
        const tabB = ops.filter((_, k) => k % 2 === 1);
        const run = async (list: number[]) => {
          let ok = 0;
          for (const i of list) if ((await reserveSlot(rig.db, { mailboxId: ids[i], nowMs: rig.clock.now })).ok) ok++;
          return ok;
        };
        const [okA, okB] = await Promise.all([run(tabA), run(tabB)]);

        // The pure model on the same arrivals (order of arrival within the batch does not change the totals).
        let state = initial(s);
        let pureOk = 0;
        for (const i of ops) {
          const r = reservePure(state, `m${i}`);
          if (r.ok) pureOk++;
          state = r.state;
        }
        expect(okA + okB).toBe(pureOk);
        for (const [i, id] of ids.entries()) {
          const n = await getCount(rig, "mailbox", id, TODAY);
          expect(n).toBeLessThanOrEqual(Math.min(30, rampCap(s.mailboxes[i].cleanDays), s.mailboxes[i].lowered));
        }
        for (const [d, cap] of s.domainCaps.entries()) {
          expect(await getCount(rig, "domain", `d${d}.example`, TODAY)).toBeLessThanOrEqual(cap);
        }
        expect(await getCount(rig, "domain", FOUNDER_DOMAIN, TODAY)).toBe(0);
        await rig.db.close();
        w = null;
      }
    },
  );
});
