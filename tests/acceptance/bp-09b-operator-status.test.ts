// BP-09b acceptance: the operator status flag (GC-I2 operator level, D420). One shared helper
// reads /status.json with cache "no-store", schema-validated; missing, malformed or unreachable
// counts as off (fail closed). Send sessions refuse to start when it is off or unreachable and a
// running session stops within 60 s of the flag turning off.
import { describe, expect, it, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { ROOT } from "../support/helpers";
import { openMemoryDb, type Db } from "../support/db";
import {
  OPERATOR_STATUS_PATH,
  OPERATOR_RECHECK_MS,
  parseOperatorStatus,
  readOperatorStatus,
  operatorAllows,
  type OperatorCheck,
} from "@/lib/ops/operator-status";
import { startSendSession, sessionAllows, type SendSession } from "@/lib/send/session";
import { servedVersionBanner, NEW_VERSION_MESSAGE } from "@/lib/app/version";

const T0 = Date.parse("2026-12-10T15:00:00Z");

type FetchCall = { url: string; init?: RequestInit };
function fetchReturning(body: unknown, status = 200) {
  const calls: FetchCall[] = [];
  const f = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (body instanceof Error) throw body;
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  };
  return { f, calls };
}

const ON = { sending: "on", message: "", google_consent_status: "in_production", google_users: 3, google_verification: "unverified" };
const OFF = { ...ON, sending: "off", message: "Sending is paused for maintenance until 3 pm PT." };

describe("BP-09b operator status helper (GC-I2)", () => {
  // @spec: prompts/BP-09b-static-site-ops.md "cache \"no-store\", bypassing the service worker, schema-validated"
  it("reads /status.json with cache no-store", async () => {
    const { f, calls } = fetchReturning(ON);
    const r = await readOperatorStatus({ fetch: f, nowMs: () => T0 });
    expect(r.ok).toBe(true);
    expect(OPERATOR_STATUS_PATH).toBe("/status.json");
    expect(new URL(calls[0].url, "https://x.test").pathname).toBe("/status.json");
    expect(calls[0].init?.cache).toBe("no-store");
    expect(r.checkedAtMs).toBe(T0);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "schema-validated, a malformed file counts as unreachable"
  it("validates the schema: sending must be on/off and message a string", () => {
    expect(parseOperatorStatus(ON)?.sending).toBe("on");
    expect(parseOperatorStatus(OFF)?.message).toMatch(/maintenance/);
    for (const bad of [null, "on", {}, { sending: "yes", message: "" }, { sending: "on" }, { sending: "on", message: 5 }]) {
      expect(parseOperatorStatus(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  // @spec: prompts/BP-09b-static-site-ops.md "Given `status.json` missing, malformed or unreachable Then sessions refuse to start"
  it("fails closed: off, missing (404), malformed and unreachable all refuse, with a plain message", async () => {
    const cases: Array<[unknown, number, "off" | "unreachable"]> = [
      [OFF, 200, "off"],
      ["not found", 404, "unreachable"],
      ["{ sending: on", 200, "unreachable"],
      [{ sending: "maybe", message: "" }, 200, "unreachable"],
      [new TypeError("Failed to fetch"), 0, "unreachable"],
    ];
    for (const [body, status, reason] of cases) {
      const r = await readOperatorStatus({ fetch: fetchReturning(body, status).f, nowMs: () => T0 });
      expect(r.ok, JSON.stringify(body)).toBe(false);
      if (!r.ok) {
        expect(r.reason).toBe(reason);
        expect(r.message.length).toBeGreaterThan(0);
      }
    }
    const off = await readOperatorStatus({ fetch: fetchReturning(OFF).f, nowMs: () => T0 });
    expect(!off.ok && off.message).toBe(OFF.message); // the founder sees the operator's own message
  });

  // @spec: prompts/BP-09b-static-site-ops.md "a running session stops within 60 s"
  it("a check older than 60 s no longer allows sending", async () => {
    expect(OPERATOR_RECHECK_MS).toBeLessThanOrEqual(60_000);
    const r = await readOperatorStatus({ fetch: fetchReturning(ON).f, nowMs: () => T0 });
    expect(operatorAllows(r, T0 + 1_000)).toBe(true);
    expect(operatorAllows(r, T0 + 60_001)).toBe(false);
    expect(operatorAllows(null, T0)).toBe(false);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "bypassing the service worker"
  it("the service worker never answers /status.json from its cache", async () => {
    const src = readFileSync(path.join(ROOT, "public", "sw.js"), "utf8");
    const listeners: Record<string, (e: unknown) => void> = {};
    let responded = false;
    const sandbox = {
      self: {
        location: { origin: "https://gtm-dashboard-df4.pages.dev" },
        addEventListener: (t: string, fn: (e: unknown) => void) => (listeners[t] = fn),
        skipWaiting: () => Promise.resolve(),
        clients: { claim: () => Promise.resolve() },
      },
      caches: {
        match: async () => new Response(JSON.stringify(ON)),
        open: async () => ({ put: async () => {}, addAll: async () => {} }),
        keys: async () => [],
        delete: async () => true,
      },
      fetch: async () => new Response(JSON.stringify(OFF)),
      URL,
      Response,
    };
    vm.runInNewContext(src, sandbox);
    listeners.fetch({
      request: { method: "GET", url: "https://gtm-dashboard-df4.pages.dev/status.json", cache: "no-store" },
      respondWith: () => {
        responded = true;
      },
    });
    expect(responded, "the service worker must let /status.json go to the network untouched").toBe(false);
  });
});

describe("BP-09b send sessions honour the operator flag (GC-I2)", () => {
  let db: Db | null = null;
  afterEach(async () => {
    await db?.close();
    db = null;
  });

  // @spec: prompts/BP-09b-static-site-ops.md "Given `status.json` set to sending \"off\" When a send session starts Then nothing sends and the founder sees the operator message"
  it("startSendSession refuses before anything else when the flag is off, showing the operator's message", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const gmailCalls: string[] = [];
    const gmail = { getProfile: async () => (gmailCalls.push("getProfile"), { ok: true, data: { emailAddress: "founder@example.com" } }) };
    const off: OperatorCheck = await readOperatorStatus({ fetch: fetchReturning(OFF).f, nowMs: () => T0 });
    const r = await startSendSession(db, { role: "owner", ws, actorId: null }, {
      clicked: true,
      token: { accessToken: "t", expiresAtMs: T0 + 3_600_000, scopes: [] } as never,
      lease: null,
      deviceId: "dev-1",
      nowMs: T0,
      zone: "America/Los_Angeles",
      gmail: gmail as never,
      mailboxId: "mb-1",
      operator: async () => off,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("operator_off");
      expect(r.message).toBe(OFF.message);
    }
    expect(gmailCalls).toEqual([]); // nothing reached Gmail
    const audit = await db.query<{ action: string }>("select action from audit_log where action like 'send.session%'");
    expect(audit.rows).toEqual([]);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "if it can't be fetched, sending stops (fail closed)"
  it("an unreachable flag refuses the session with code operator_unreachable", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const down = await readOperatorStatus({ fetch: fetchReturning(new TypeError("Failed to fetch")).f, nowMs: () => T0 });
    const r = await startSendSession(db, { role: "owner", ws, actorId: null }, {
      clicked: true,
      token: null,
      lease: null,
      deviceId: "dev-1",
      nowMs: T0,
      zone: "America/Los_Angeles",
      gmail: { getProfile: async () => ({ ok: true, data: { emailAddress: "" } }) } as never,
      mailboxId: "mb-1",
      operator: async () => down,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("operator_unreachable");
  });

  // @spec: prompts/BP-09b-static-site-ops.md "at least every 60 s during a send session"
  it("a running session stops once the last operator check is off or older than 60 s", () => {
    const session: SendSession = { id: "ss_1", deviceId: "dev-1", startedAtMs: T0, untilMs: T0 + 50 * 60_000, dayKey: "2026-12-10" };
    const token = { accessToken: "t", expiresAtMs: T0 + 3_600_000, scopes: [] } as never;
    const zone = "America/Los_Angeles";
    const fresh: OperatorCheck = { ok: true, status: parseOperatorStatus(ON)!, checkedAtMs: T0 };
    const turnedOff: OperatorCheck = { ok: false, reason: "off", message: OFF.message, checkedAtMs: T0 + 30_000 };
    expect(sessionAllows(session, token, { nowMs: T0 + 10_000, zone, operator: fresh }).ok).toBe(true);
    const stale = sessionAllows(session, token, { nowMs: T0 + 61_000, zone, operator: fresh });
    expect(stale.ok).toBe(false);
    const off = sessionAllows(session, token, { nowMs: T0 + 31_000, zone, operator: turnedOff });
    expect(off.ok).toBe(false);
    if (!off.ok) expect(off.message).toBe(OFF.message);
  });
});

describe("BP-09b rollback while founders have the app open (UI-94 re-test)", () => {
  // @spec: prompts/BP-09b-static-site-ops.md "Given a bad deploy When Alicia rolls back Then the previous build serves, and open apps show the update banner rather than breaking"
  it("a served version different from the running one, older or newer, shows the banner and never auto-reloads", () => {
    for (const served of ["2026.12.09-1", "2026.12.11-1"]) {
      const b = servedVersionBanner({ running: "2026.12.10-1", served });
      expect(b.show).toBe(true);
      expect(b.autoReload).toBe(false);
      expect(b.message).toBe(NEW_VERSION_MESSAGE);
    }
    expect(servedVersionBanner({ running: "2026.12.10-1", served: "2026.12.10-1" }).show).toBe(false);
    // An unreachable version file never breaks the open app.
    expect(servedVersionBanner({ running: "2026.12.10-1", served: null }).show).toBe(false);
  });
});
