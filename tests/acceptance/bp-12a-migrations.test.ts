// BP-12a tests-first (tests-ahead draft, D451): the D450 migrations. send_counters,
// health_events, the workspace pause columns, the sending_domains pause/halt/cap columns, and
// the columns the gate needs on earlier tables (mailboxes.time_zone, sequences.mailbox_id,
// sequence_steps.blocked_reason, sends.domain_id and sends.reserved_at). Each constraint test
// first writes a VALID row, so it cannot pass today merely because a table or column is
// missing (BUILD_LESSONS, BP-04b).
//
// Shapes these tests fix (D451):
//   send_counters (scope 'mailbox' | 'domain', scope_id text = mailbox id or lower-case domain, day date, count int ≥ 0), unique (scope, scope_id, day)
//   health_events (workspace_id, scope 'mailbox' | 'domain' | 'workspace', scope_id text, metric text, value numeric, action 'alert' | 'pause' | 'halt', created_at)
//   workspaces.paused_at timestamptz, workspaces.paused_reason in (owner, health, kill)
//   mailboxes.paused_reason also takes owner, health, kill; mailboxes.time_zone text (IANA)
//   sending_domains.paused_at, halted_at timestamptz; daily_cap int 0–30
//   mailboxes.daily_cap is never above min(30, 10 + 5·⌊clean_days/3⌋) (DATA_MODEL T rule)
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, type MailRig } from "../support/mail";
import { seedPassingDomain, FOUNDER_DOMAIN, TODAY } from "../support/gate";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

async function columns(r: MailRig, table: string): Promise<string[]> {
  const q = await r.db.query<{ c: string }>("select column_name as c from information_schema.columns where table_name = $1", [table]);
  return q.rows.map((x) => x.c);
}

async function columnType(r: MailRig, table: string, column: string): Promise<string | undefined> {
  const q = await r.db.query<{ t: string }>("select data_type as t from information_schema.columns where table_name = $1 and column_name = $2", [table, column]);
  return q.rows[0]?.t;
}

async function rejects(r: MailRig, sql: string, params: unknown[] = []): Promise<boolean> {
  try {
    await r.db.raw.query(sql, params);
    return false;
  } catch {
    return true;
  }
}

describe("BP-12a migrations (DATA_MODEL §3c; D450)", () => {
  it("creates send_counters: one row per scope, scope id and day, count never negative", async () => {
    // @spec: docs/spec/DATA_MODEL.md "Emails per mailbox and per domain per day (LinkedIn not counted); scope, scope_id, day, count"
    rig = await mailRig();
    expect(await columns(rig, "send_counters")).toEqual(expect.arrayContaining(["scope", "scope_id", "day", "count"]));
    expect(await columnType(rig, "send_counters", "day")).toBe("date");
    await rig.db.raw.query("insert into send_counters (scope, scope_id, day, count) values ('mailbox', $1, $2::date, 3)", [rig.mailboxId, TODAY]);
    await rig.db.raw.query("insert into send_counters (scope, scope_id, day, count) values ('domain', $1, $2::date, 3)", [FOUNDER_DOMAIN, TODAY]);
    expect(await rejects(rig, "insert into send_counters (scope, scope_id, day, count) values ('mailbox', $1, $2::date, 1)", [rig.mailboxId, TODAY])).toBe(true);
    expect(await rejects(rig, "insert into send_counters (scope, scope_id, day, count) values ('mailbox', 'x', $1::date, -1)", [TODAY])).toBe(true);
    expect(await rejects(rig, "insert into send_counters (scope, scope_id, day, count) values ('linkedin', 'x', $1::date, 1)", [TODAY])).toBe(true);
  });

  it("creates health_events with scope, metric and action (alert, pause, halt)", async () => {
    // @spec: docs/spec/DATA_MODEL.md "Bounce and complaint rates; scope, metric, action (alert/pause/halt)"
    rig = await mailRig();
    expect(await columns(rig, "health_events")).toEqual(expect.arrayContaining(["id", "workspace_id", "scope", "scope_id", "metric", "value", "action", "created_at"]));
    expect(await columnType(rig, "health_events", "created_at")).toBe("timestamp with time zone");
    await rig.db.raw.query("insert into health_events (workspace_id, scope, scope_id, metric, value, action) values ($1, 'mailbox', $2, 'bounce_rate', 0.01, 'alert')", [
      rig.ws,
      rig.mailboxId,
    ]);
    expect(
      await rejects(rig, "insert into health_events (workspace_id, scope, scope_id, metric, value, action) values ($1, 'mailbox', $2, 'bounce_rate', 0.01, 'ignore')", [
        rig.ws,
        rig.mailboxId,
      ]),
    ).toBe(true);
  });

  it("adds the workspace pause columns; the reason is owner, health or kill", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "the pause columns `workspaces.paused_at` and `workspaces.paused_reason` (owner, health, kill"
    rig = await mailRig();
    expect(await columnType(rig, "workspaces", "paused_at")).toBe("timestamp with time zone");
    for (const reason of ["owner", "health", "kill"]) {
      await rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = $1", [reason]);
    }
    await rig.db.raw.query("update workspaces set paused_at = null, paused_reason = null");
    expect(await rejects(rig, "update workspaces set paused_at = now(), paused_reason = 'holiday'")).toBe(true);
  });

  it("mailboxes.paused_reason keeps BP-03e's values and takes the same owner, health and kill values", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "`mailboxes.paused_reason` already exists from BP-03e and takes the same values"
    rig = await mailRig();
    for (const reason of ["needs_sign_in", "admin_blocked", "scope_missing", "owner", "health", "kill", null]) {
      await rig.db.raw.query("update mailboxes set paused_reason = $2 where id = $1", [rig.mailboxId, reason]);
    }
    expect(await rejects(rig, "update mailboxes set paused_reason = 'holiday' where id = $1", [rig.mailboxId])).toBe(true);
    expect(await columns(rig, "mailboxes")).toEqual(expect.arrayContaining(["time_zone"]));
  });

  it("adds paused_at, halted_at and daily_cap (0–30) to sending_domains", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "the paused_at, halted_at and daily_cap columns on `sending_domains`"
    rig = await mailRig();
    await seedPassingDomain(rig);
    expect(await columnType(rig, "sending_domains", "paused_at")).toBe("timestamp with time zone");
    expect(await columnType(rig, "sending_domains", "halted_at")).toBe("timestamp with time zone");
    await rig.db.raw.query("update sending_domains set paused_at = now(), halted_at = now(), daily_cap = 30 where domain = $1", [FOUNDER_DOMAIN]);
    await rig.db.raw.query("update sending_domains set daily_cap = 0 where domain = $1", [FOUNDER_DOMAIN]);
    expect(await rejects(rig, "update sending_domains set daily_cap = 31 where domain = $1", [FOUNDER_DOMAIN])).toBe(true);
  });

  it("a mailbox's daily cap can never be set above its ramp (DATA_MODEL T rule)", async () => {
    // @spec: docs/spec/DATA_MODEL.md "cap ≤ min(30, 10 + 5·⌊clean_days/3⌋), never raised above the ramp"
    rig = await mailRig();
    await rig.db.raw.query("update mailboxes set clean_days = 0, daily_cap = 10 where id = $1", [rig.mailboxId]);
    await rig.db.raw.query("update mailboxes set daily_cap = 4 where id = $1", [rig.mailboxId]);
    expect(await rejects(rig, "update mailboxes set daily_cap = 11 where id = $1", [rig.mailboxId])).toBe(true);
    await rig.db.raw.query("update mailboxes set clean_days = 6, daily_cap = 20 where id = $1", [rig.mailboxId]);
    expect(await rejects(rig, "update mailboxes set daily_cap = 21 where id = $1", [rig.mailboxId])).toBe(true);
    await rig.db.raw.query("update mailboxes set clean_days = 60, daily_cap = 30 where id = $1", [rig.mailboxId]);
    expect(await rejects(rig, "update mailboxes set daily_cap = 31 where id = $1", [rig.mailboxId])).toBe(true);
  });

  it("adds the gate's columns on earlier tables: sequences.mailbox_id, sequence_steps.blocked_reason, sends.domain_id and sends.reserved_at", async () => {
    // @spec: prompts/BP-12a-send-gate-outbox.md "sequences pinned to one mailbox (GC-B4)"
    rig = await mailRig();
    expect(await columns(rig, "sequences")).toEqual(expect.arrayContaining(["mailbox_id"]));
    expect(await columns(rig, "sequence_steps")).toEqual(expect.arrayContaining(["blocked_reason"]));
    expect(await columns(rig, "sends")).toEqual(expect.arrayContaining(["domain_id", "reserved_at"]));
    expect(await columnType(rig, "sends", "reserved_at")).toBe("timestamp with time zone");
  });

  it("a health pause on a mailbox restarts its ramp at 10 (DATA_MODEL: a pause resets the ramp)", async () => {
    // @spec: docs/spec/DATA_MODEL.md "A pause resets the ramp"
    rig = await mailRig();
    await rig.db.raw.query("update mailboxes set clean_days = 12, daily_cap = 30 where id = $1", [rig.mailboxId]);
    await rig.db.raw.query("insert into health_events (workspace_id, scope, scope_id, metric, value, action) values ($1, 'mailbox', $2, 'bounce_rate', 0.03, 'pause')", [
      rig.ws,
      rig.mailboxId,
    ]);
    const m = await rig.db.query<{ clean_days: number; daily_cap: number }>("select clean_days, daily_cap from mailboxes where id = $1", [rig.mailboxId]);
    expect(m.rows[0]).toEqual({ clean_days: 0, daily_cap: 10 });
  });

  it("an alert does not touch the ramp", async () => {
    // @spec: docs/spec/DATA_MODEL.md "A pause resets the ramp"
    rig = await mailRig();
    await rig.db.raw.query("update mailboxes set clean_days = 12, daily_cap = 30 where id = $1", [rig.mailboxId]);
    await rig.db.raw.query("insert into health_events (workspace_id, scope, scope_id, metric, value, action) values ($1, 'mailbox', $2, 'bounce_rate', 0.015, 'alert')", [
      rig.ws,
      rig.mailboxId,
    ]);
    const m = await rig.db.query<{ clean_days: number; daily_cap: number }>("select clean_days, daily_cap from mailboxes where id = $1", [rig.mailboxId]);
    expect(m.rows[0]).toEqual({ clean_days: 12, daily_cap: 30 });
  });
});
