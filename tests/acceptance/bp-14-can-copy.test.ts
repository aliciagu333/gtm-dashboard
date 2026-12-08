// BP-14 GC-J2: LinkedIn items obey the same stops as email. canCopy(item) runs at render and on
// click and checks kill switch, pause, Owner away, suppression, account stopped and an open reply
// check, in that order; suppress() cancels to_paste (and pasted) steps, so the item disappears.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedLinkedIn, setAccountStatus, ownerCtx, idem, stepStatus, liActions, T0 } from "../support/linkedin";
import { canCopy, type CopyState } from "@/lib/linkedin/can-copy";
import { linkedinToSend } from "@/lib/linkedin/list";
import { markCopied } from "@/lib/linkedin/actions";
import { createSuppressor } from "../support/bp14-upstream"; // BP-11 by path until it merges (D494)

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const clear: CopyState = { killSwitch: false, paused: false, ownerAway: false, suppressed: false, accountStopped: false, openReplyCheck: false };

describe("canCopy(item) reasons (GC-J2)", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "Given the kill switch, a pause, an account stop or an open reply check Then canCopy is false and the reason is shown (GC-J2)"
  it("each stop alone makes canCopy false with its own reason and a plain-words message", () => {
    expect(canCopy(clear)).toEqual({ ok: true });
    const cases: Array<[keyof CopyState, string]> = [
      ["killSwitch", "kill_switch"],
      ["paused", "paused"],
      ["ownerAway", "owner_away"],
      ["suppressed", "suppressed"],
      ["accountStopped", "account_stopped"],
      ["openReplyCheck", "open_reply_check"],
    ];
    const messages = new Set<string>();
    for (const [flag, reason] of cases) {
      const v = canCopy({ ...clear, [flag]: true });
      expect({ flag, ok: v.ok }).toEqual({ flag, ok: false });
      if (!v.ok) {
        expect({ flag, reason: v.reason }).toEqual({ flag, reason });
        expect(v.message.length).toBeGreaterThan(5);
        messages.add(v.message);
      }
    }
    expect(messages.size).toBe(cases.length);
  });

  // @spec: docs/spec/GUARDRAILS_CODE.md "checks: kill switch, pause, Owner away, suppression, account stopped, open reply check"
  it("checks in the spec order: the first stop that holds is the reason shown", () => {
    const all: CopyState = { killSwitch: true, paused: true, ownerAway: true, suppressed: true, accountStopped: true, openReplyCheck: true };
    const order = ["killSwitch", "paused", "ownerAway", "suppressed", "accountStopped", "openReplyCheck"] as const;
    const reasons = ["kill_switch", "paused", "owner_away", "suppressed", "account_stopped", "open_reply_check"];
    let state = { ...all };
    order.forEach((flag, i) => {
      const v = canCopy(state);
      expect(v.ok ? null : v.reason).toBe(reasons[i]);
      state = { ...state, [flag]: false };
    });
    expect(canCopy(state)).toEqual({ ok: true });
  });
});

describe("the list at render (GC-J2)", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "canCopy false: button hidden with the reason"
  it("a workspace pause keeps the item but hides the button and shows the reason", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    await db.query("update workspaces set paused_at = now(), paused_reason = 'owner' where id = $1", [s.ws]);
    const items = await linkedinToSend(db, s.ws, { nowMs: T0 });
    expect(items).toHaveLength(1);
    expect(items[0].verdict.ok).toBe(false);
    if (!items[0].verdict.ok) expect(items[0].verdict.reason).toBe("paused");
  });

  // @spec: prompts/BP-14-linkedin-helper.md "Given the kill switch, a pause, an account stop or an open reply check Then canCopy is false and the reason is shown (GC-J2)"
  it("the kill switch (paused_reason kill, D450) and an open reply check each block the item", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    await db.query("update workspaces set paused_at = now(), paused_reason = 'kill' where id = $1", [s.ws]);
    let items = await linkedinToSend(db, s.ws, { nowMs: T0 });
    expect(items[0].verdict.ok ? null : items[0].verdict.reason).toBe("kill_switch");
    await db.query("update workspaces set paused_at = null, paused_reason = null where id = $1", [s.ws]);
    await setAccountStatus(db, s.accountId, "replied"); // state setup with triggers off (D495)
    items = await linkedinToSend(db, s.ws, { nowMs: T0 });
    expect(items.every((i: { verdict: { ok: boolean } }) => !i.verdict.ok)).toBe(true);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "Given a person who unsubscribes When the list is open or reloaded Then their LinkedIn item disappears and Copy is refused if clicked from a stale tab (GC-J2)"
  it("a person who unsubscribes: their to_paste step is cancelled and the item disappears on reload", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liStatus: "to_paste" });
    const other = await seedLinkedIn(db, { domain: "harbor.example.com", name: "Sam Ortiz" });
    expect(await linkedinToSend(db, s.ws, { nowMs: T0 })).toHaveLength(2);
    await createSuppressor(db).suppress(s.ws, { email: s.email }, "unsubscribe_link");
    expect(await stepStatus(db, s.liSteps[0])).toBe("cancelled");
    const items = await linkedinToSend(db, s.ws, { nowMs: T0 });
    expect(items.map((i: { stepId: string }) => i.stepId)).toEqual([other.liSteps[0]]);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "Copy is refused if clicked from a stale tab (GC-J2)"
  it("Copy from a stale tab (rendered before the opt-out) is refused on click and logs nothing", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    const stale = await linkedinToSend(db, s.ws, { nowMs: T0 });
    expect(stale[0].verdict.ok).toBe(true);
    await createSuppressor(db).suppress(s.ws, { email: s.email }, "reply_opt_out");
    const r = await markCopied(db, ownerCtx(s.ws), { stepId: stale[0].stepId, method: "copy_open", idempotencyId: idem("stale"), nowMs: T0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message.length).toBeGreaterThan(5);
    expect(await liActions(db)).toHaveLength(0);
  });

  // @spec: docs/spec/DATA_MODEL.md "suppress() F inserts the hash, cancels scheduled, preflight, to_paste and pasted steps"
  it("suppression also cancels a pasted LinkedIn step", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liStatus: "pasted" });
    await createSuppressor(db).suppress(s.ws, { email: s.email }, "reply_opt_out");
    expect(await stepStatus(db, s.liSteps[0])).toBe("cancelled");
  });
});
