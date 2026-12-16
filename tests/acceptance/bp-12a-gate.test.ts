// BP-12a tests-first (tests-ahead draft, D451): the one send gate. canSend runs the checks in
// the GUARDRAILS_CODE "One gate" order (operator flag first, D450), inside one transaction in the
// leader tab, ≤60 s before the Gmail call; any failed or UNKNOWN check keeps the item unsent with
// that check's plain reason stored on the step (fail closed, BR-10, CC-20).
//
// Module API these tests fix (BP-12a):
//   @/lib/send/gate   GATE_ORDER: readonly GateCheck[] (16 ids, below);  GATE_REASONS: Record<GateCheck, string>
//                     runGate(checks: Record<GateCheck, () => CheckOutcome | Promise<CheckOutcome>>) -> GateResult
//                       CheckOutcome = { pass: true } | { pass: false; reason?: string } | { pass: "unknown"; reason?: string }
//                       GateResult  = { ok: true } | { ok: false; check: GateCheck; reason: string; unknown: boolean }
//                     canSend(db, { stepId }, deps) -> GateResult  (deps: operator, deviceId, lease, session, token, backup, zone, signedInEmail, nowMs)
//                     sendBlockers(db, { ws, deviceId, lease, backup, nowMs }) -> Array<{ key: "gmail" | "backup" | "legal_identity" | "sending_lock"; label }>
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { openMemoryDb, type Db } from "../support/db";
import { gateWorld, OPERATOR_OFF, OTHER_DEVICE, lease, HOUR, T0, FOUNDER_DOMAIN, type GateWorld } from "../support/gate";
import { createSuppressor } from "@/lib/suppression/suppress";
import { GATE_ORDER, GATE_REASONS, runGate, canSend, sendBlockers, type GateCheck } from "@/lib/send/gate";

let w: GateWorld | null = null;
let db: Db | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  await db?.close();
  w = null;
  db = null;
});

const has = (re: RegExp, s: string): boolean => re.exec(s) !== null;
const PASS = () => ({ pass: true as const });
const allPass = () => Object.fromEntries(GATE_ORDER.map((c) => [c, PASS])) as Record<GateCheck, () => { pass: true }>;

describe("BP-12a gate order is one list in code, matching GUARDRAILS_CODE (CC-04, CC-20)", () => {
  it("GATE_ORDER is the prompt's order: operator flag first, then GUARDRAILS' kill switch … send window", () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "The operator status flag (`src/lib/ops/operator-status.ts`, BP-09b) comes first, and the `sending_device` check (sending lock + send session + backup verified in 24 h, GC-A7) sits right after pauses, as in the tests-ahead gate."
    expect([...GATE_ORDER]).toEqual([
      "operator",
      "kill_switch",
      "pauses",
      "sending_device",
      "restore_hold", // D472: BP-13's post-restore hold (DB-101) sits after the device check
      "owner",
      "approval",
      "suppression",
      "account_stopped",
      "reply_check_open",
      "reply_capture",
      "legal_footer",
      "email_valid",
      "region",
      "domain",
      "cap",
      "send_window",
    ]);
  });

  it("the GUARDRAILS_CODE \"One gate\" sentence lists the same checks in the same relative order", () => {
    // @spec: docs/spec/GUARDRAILS_CODE.md "It checks, in this order: kill switch → pauses → Owner seat and sign-off → Owner away → approval (content hash) → suppression → account stopped or new reply → open reply check → reply capture healthy → legal identity and footer → email valid → region → domain authentication and health → cap → send window"
    const doc = readFileSync(path.join(ROOT, "docs", "spec", "GUARDRAILS_CODE.md"), "utf8");
    const line = /It checks, in this order: ([^.]+)\./.exec(doc)![1];
    const spec = line.split("→").map((s) => s.trim());
    const toCode: Record<string, GateCheck> = {
      "kill switch": "kill_switch",
      pauses: "pauses",
      "Owner seat and sign-off": "owner",
      "Owner away": "owner",
      "approval (content hash)": "approval",
      suppression: "suppression",
      "account stopped or new reply": "account_stopped",
      "open reply check": "reply_check_open",
      "reply capture healthy": "reply_capture",
      "legal identity and footer": "legal_footer",
      "email valid": "email_valid",
      region: "region",
      "domain authentication and health": "domain",
      cap: "cap",
      "send window": "send_window",
    };
    const mapped = spec.map((s) => toCode[s]);
    expect(mapped.every(Boolean)).toBe(true);
    const idx = mapped.map((c) => GATE_ORDER.indexOf(c));
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
  });

  it("every check has its own plain-words reason (no codes, no blanks)", () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "each failure stored as the step's blocked reason in plain words"
    for (const c of GATE_ORDER) {
      const r = GATE_REASONS[c];
      expect({ c, ok: typeof r === "string" && r.length > 3 && !has(/[a-z]+_[a-z]+/, r) }).toEqual({ c, ok: true });
    }
    expect(new Set(GATE_ORDER.map((c) => GATE_REASONS[c])).size).toBe(GATE_ORDER.length);
  });
});

describe("BP-12a every input fails closed (CC-20)", () => {
  for (const check of [
    "operator",
    "kill_switch",
    "pauses",
    "sending_device",
    "owner",
    "approval",
    "suppression",
    "account_stopped",
    "reply_check_open",
    "reply_capture",
    "legal_footer",
    "email_valid",
    "region",
    "domain",
    "cap",
    "send_window",
  ] as const) {
    it(`"${check}" returning UNKNOWN, or throwing, keeps the item unsent with that check's reason`, async () => {
      // @spec: prompts/BP-12a-send-gate-outbox.md "Each canSend input returning UNKNOWN in turn leaves the item unsent with that check's plain reason (CC-20)."
      const unknown = await runGate({ ...allPass(), [check]: () => ({ pass: "unknown" as const }) });
      expect(unknown).toEqual({ ok: false, check, reason: GATE_REASONS[check], unknown: true });
      const thrown = await runGate({
        ...allPass(),
        [check]: () => {
          throw new Error("reader exploded");
        },
      });
      expect(thrown).toEqual({ ok: false, check, reason: GATE_REASONS[check], unknown: true });
    });
  }

  it("the first failing check in order wins, and later checks are not even read", async () => {
    // @spec: docs/spec/GUARDRAILS_CODE.md "If any check fails, the item stays unsent and records the reason"
    const read: string[] = [];
    const checks = Object.fromEntries(
      GATE_ORDER.map((c) => [c, () => (read.push(c), c === "suppression" || c === "cap" ? { pass: false as const } : { pass: true as const })]),
    ) as Record<GateCheck, () => { pass: boolean }>;
    const r = await runGate(checks as never);
    expect(r).toMatchObject({ ok: false, check: "suppression", unknown: false });
    expect(read).toEqual(GATE_ORDER.slice(0, GATE_ORDER.indexOf("suppression") + 1));
    expect(await runGate(allPass())).toEqual({ ok: true });
  });
});

describe("BP-12a canSend against the database (each check: pass and fail)", () => {
  async function blockedBy(mutate: (w: GateWorld) => Promise<Partial<ReturnType<GateWorld["deps"]>> | void>, expected: GateCheck) {
    w = await gateWorld();
    const over = (await mutate(w)) ?? {};
    const r = await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps(over));
    expect(r).toMatchObject({ ok: false, check: expected });
    const row = await w.rig.db.query<{ reason: string | null }>("select blocked_reason as reason from sequence_steps where id = $1", [w.o.steps[0].id]);
    expect(row.rows[0].reason).toBe(GATE_REASONS[expected]);
    expect(w.rig.fake.sendCount()).toBe(0);
    return r;
  }

  it("the passing world passes, and stores no blocked reason", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Nothing goes out unless every rule says yes at that moment"
    w = await gateWorld();
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toEqual({ ok: true });
    const row = await w.rig.db.query<{ reason: string | null }>("select blocked_reason as reason from sequence_steps where id = $1", [w.o.steps[0].id]);
    expect(row.rows[0].reason).toBeNull();
  });

  it("operator flag off fails first, with the operator's own message (GC-I2 re-test)", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Operator status flag off: canSend fails with the operator message (GC-I2)."
    w = await gateWorld();
    const r = await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps({ operator: OPERATOR_OFF(T0), backup: { lastVerifiedAtMs: null, pendingUpload: false } }));
    expect(r).toMatchObject({ ok: false, check: "operator" });
    if (!r.ok) expect(r.reason).toBe("Sending is paused for maintenance until 3 pm PT.");
    const missing = await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps({ operator: null }));
    expect(missing).toMatchObject({ ok: false, check: "operator" });
  });

  it("workspace kill switch, workspace pause and mailbox pause each block", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Pause and kill flags are read from the primary database"
    expect(await blockedBy(async (x) => void (await x.rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'kill'")), "kill_switch")).toMatchObject({ ok: false });
    await w!.rig.db.close();
    expect(await blockedBy(async (x) => void (await x.rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'owner'")), "pauses")).toMatchObject({ ok: false });
    await w!.rig.db.close();
    expect(await blockedBy(async (x) => void (await x.rig.db.raw.query("update mailboxes set paused_reason = 'owner'")), "pauses")).toMatchObject({ ok: false });
  });

  it("no session, lock on another device, or a backup older than 24 h each block at the device check", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Only the device holding the sending lock (BP-01b) sends, only inside a send session (BP-03e)."
    expect(await blockedBy(async () => ({ session: null }), "sending_device")).toMatchObject({ ok: false });
    await w!.rig.db.close();
    expect(await blockedBy(async () => ({ lease: lease(OTHER_DEVICE, T0) }), "sending_device")).toMatchObject({ ok: false });
    await w!.rig.db.close();
    expect(await blockedBy(async () => ({ backup: { lastVerifiedAtMs: T0 - 25 * HOUR, pendingUpload: false } }), "sending_device")).toMatchObject({ ok: false });
  });

  it("a signed-in account that is not the Owner's mailbox blocks at the owner check", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "Owner seat and sign-off → Owner away"
    expect(await blockedBy(async () => ({ signedInEmail: "someone.else@example.com" }), "owner")).toMatchObject({ ok: false });
  });

  it("a body changed after approval blocks at the approval check (content hash)", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "approval (content hash)"
    expect(await blockedBy(async (x) => void (await x.rig.db.raw.query("update message_bodies set body = body || ' P.S. one more thing' where step_id = $1", [x.o.steps[0].id])), "approval")).toMatchObject({ ok: false });
  });

  it("a suppressed recipient blocks at the suppression check", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "→ suppression →"
    expect(await blockedBy(async (x) => void (await createSuppressor(x.rig.db).suppress(x.rig.ws, { email: x.o.people[0].email }, "reply_opt_out")), "suppression")).toMatchObject({ ok: false });
  });

  it("a human reply from the account after approval blocks at the account check", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "account stopped or new reply"
    const r = await blockedBy(async (x) => {
      await x.rig.db.raw.query(
        `insert into replies (workspace_id, person_id, account_id, gmail_message_id, thread_id, from_address, received_at, source)
         values ($1, $2, $3, 'r-1', 't-1', $4, now(), 'gmail_check')`,
        [x.rig.ws, x.o.people[0].id, x.o.accountId, x.o.people[0].email],
      );
    }, "account_stopped");
    expect(r).toMatchObject({ ok: false });
  });

  it("reply capture older than 5 minutes blocks with \"Replies not checked\" (EM-31 re-test)", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "reply capture healthy"
    expect(await blockedBy(async (x) => ({ nowMs: x.rig.clock.now + 6 * 60_000 }), "reply_capture")).toMatchObject({ ok: false });
    expect(GATE_REASONS.reply_capture).toMatch(/replies not checked/i);
  });

  it("missing legal identity, an invalid email, an unknown region and a failing domain each block at their check", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "legal identity and footer → email valid → region → domain authentication and health"
    expect(await blockedBy(async (x) => void (await x.rig.db.raw.query("delete from legal_identity")), "legal_footer")).toMatchObject({ ok: false });
    await w!.rig.db.close();
    expect(await blockedBy(async (x) => void (await x.rig.db.raw.query("update people set email_status = 'invalid' where id = $1", [x.o.people[0].id])), "email_valid")).toMatchObject({ ok: false });
    await w!.rig.db.close();
    expect(await blockedBy(async (x) => void (await x.rig.db.raw.query("update people set region = 'unknown' where id = $1", [x.o.people[0].id])), "region")).toMatchObject({ ok: false });
    await w!.rig.db.close();
    expect(await blockedBy(async (x) => void (await x.rig.db.raw.query("update sending_domains set dkim = 'fail' where domain = $1", [FOUNDER_DOMAIN])), "domain")).toMatchObject({ ok: false });
  });

  it("a domain whose halt flag is set stops every mailbox on it at the next check (F-S4-19)", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "A domain halt flag (fixture) stops every mailbox on it within one cycle (F-S4-19)."
    expect(await blockedBy(async (x) => void (await x.rig.db.raw.query("update sending_domains set halted_at = now() where domain = $1", [FOUNDER_DOMAIN])), "domain")).toMatchObject({ ok: false });
  });

  it("a step that is not approved (Undo before the first send) is refused (UI-43 re-test)", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "approval (content hash)"
    expect(await blockedBy(async (x) => void (await x.rig.db.raw.query("update approvals set undone_at = now(), void_reason = 'undo' where undone_at is null")), "approval")).toMatchObject({ ok: false });
  });
});

describe("BP-12a \"Nothing can send yet\" (GC-A7, DB-113, DB-114)", () => {
  it("names each missing precondition: Gmail, a verified backup in 24 h, legal identity, the sending lock here", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "No verified backup in 24 h, or the sending lock on another device, or no legal identity: nothing sends and \"Nothing can send yet\" names the missing item (GC-A7, DB-113, DB-114)."
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const b = await sendBlockers(db, { ws, deviceId: "laptop", lease: lease(OTHER_DEVICE, T0), backup: { lastVerifiedAtMs: null, pendingUpload: false }, nowMs: T0 });
    expect(b.map((x) => x.key).sort()).toEqual(["backup", "gmail", "legal_identity", "sending_lock"]);
    for (const x of b) expect(x.label.length).toBeGreaterThan(0);
  });

  it("with everything in place there is nothing to list", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "the \"Nothing can send yet\" blocker names the missing item"
    w = await gateWorld();
    const d = w.deps();
    expect(await sendBlockers(w.rig.db, { ws: w.rig.ws, deviceId: d.deviceId, lease: d.lease, backup: d.backup, nowMs: d.nowMs })).toEqual([]);
  });
});
