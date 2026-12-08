// BP-14 GC-H2 and flow (b) on the app side: assisted paste is off by default, on only after the
// risk notice is accepted, capped at 15 a day by default (0–30), Chromium only, and copy-and-open
// always works. The app hands the extension one pending message with the cap and today's count;
// the app's linkedin_actions is the source of truth for the count (D490).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedLinkedIn, ownerCtx, idem, settingsRow, liActions, auditCount, stepStatus, MESSAGE, T0, DAY_START } from "../support/linkedin";
import { offeredActions, buildPending, RISK_NOTICE, PASTE_REMINDER, NOTICE_VERSION } from "@/lib/linkedin/assist";
import { acceptAssistNotice, declineAssistNotice, setDailyCap, recordExtensionPaste, markCopied } from "@/lib/linkedin/actions";
import { pasteCountToday } from "@/lib/linkedin/list";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const base = { noticeAccepted: true, extensionInstalled: true, browser: "chromium" as const, cap: 15, pastesToday: 0 };

describe("what the list offers (GC-H2)", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "Given assisted paste not accepted When the founder looks at the list Then only copy-and-open is offered"
  it("notice not accepted, extension missing or a non-Chromium browser: only copy-and-open", () => {
    expect(offeredActions(base)).toEqual({ copyOpen: true, pasteForMe: true });
    expect(offeredActions({ ...base, noticeAccepted: false })).toEqual({ copyOpen: true, pasteForMe: false });
    expect(offeredActions({ ...base, extensionInstalled: false })).toEqual({ copyOpen: true, pasteForMe: false });
    expect(offeredActions({ ...base, browser: "firefox" })).toEqual({ copyOpen: true, pasteForMe: false });
    expect(offeredActions({ ...base, browser: "webkit" })).toEqual({ copyOpen: true, pasteForMe: false });
  });

  // @spec: prompts/BP-14-linkedin-helper.md "Given paste #16 with the default cap Then only copy-and-open is offered (GC-H2)"
  it("paste #16 with the default cap of 15: only copy-and-open; a cap of 0 turns paste off", () => {
    expect(offeredActions({ ...base, pastesToday: 14 }).pasteForMe).toBe(true);
    expect(offeredActions({ ...base, pastesToday: 15 })).toEqual({ copyOpen: true, pasteForMe: false });
    expect(offeredActions({ ...base, cap: 0 })).toEqual({ copyOpen: true, pasteForMe: false });
    expect(offeredActions({ ...base, cap: 30, pastesToday: 29 }).pasteForMe).toBe(true);
  });
});

describe("LI.assist.enable: the risk notice", () => {
  // @spec: docs/spec/LINKEDIN_HELPER.md "## Risk notice copy"
  it("uses the LINKEDIN_HELPER copy word for word, with the cap filled in", () => {
    expect(RISK_NOTICE.title).toBe("Turn on assisted paste?");
    const body = RISK_NOTICE.body(15);
    expect(body).toContain("This puts your approved message into the LinkedIn message box you have open. You still read it and press Send yourself.");
    expect(body).toContain(
      "LinkedIn's rules ban automated activity and some browser extensions, and LinkedIn checks browsers for extensions. Using this helper could get your LinkedIn account restricted, and we can't prevent that.",
    );
    expect(body).toContain("It never sends, connects or reads your LinkedIn pages. It's limited to 15 pastes a day, and \"Copy and open\" always works without it.");
    expect(RISK_NOTICE.checkbox).toBe("I understand the risk to my LinkedIn account.");
    expect(RISK_NOTICE.accept).toBe("Turn on");
    expect(RISK_NOTICE.decline).toBe("Keep it off");
    expect(PASTE_REMINDER).toBe("Pasted. Check it, then press Send yourself.");
  });

  // @spec: prompts/BP-14-linkedin-helper.md "user_settings.li_notice_accepted_at; audit row"
  it("off by default; accepting stores the time and notice version with an audit row; declining changes nothing", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    expect((await settingsRow(db)).li_notice_accepted_at).toBeNull();
    const d = await declineAssistNotice(db, ownerCtx(s.ws), { idempotencyId: idem("no"), nowMs: T0 });
    expect(d.ok).toBe(true);
    expect((await settingsRow(db)).li_notice_accepted_at).toBeNull();
    const before = await auditCount(db);
    const unticked = await acceptAssistNotice(db, ownerCtx(s.ws), { understood: false, idempotencyId: idem("half"), nowMs: T0 });
    expect(unticked.ok).toBe(false);
    expect((await settingsRow(db)).li_notice_accepted_at).toBeNull();
    const a = await acceptAssistNotice(db, ownerCtx(s.ws), { understood: true, idempotencyId: idem("yes"), nowMs: T0 });
    expect(a.ok).toBe(true);
    const row = await settingsRow(db);
    expect(row.li_notice_accepted_at).not.toBeNull();
    expect(row.li_notice_version).toBe(NOTICE_VERSION);
    expect(await auditCount(db)).toBeGreaterThan(before);
  });
});

describe("LI.assist.paste: the extension's pasted report", () => {
  async function accepted(d: Db) {
    const s = await seedLinkedIn(d);
    await acceptAssistNotice(d, ownerCtx(s.ws), { understood: true, idempotencyId: idem("acc"), nowMs: T0 });
    await markCopied(d, ownerCtx(s.ws), { stepId: s.liSteps[0], method: "extension", idempotencyId: idem("handover"), nowMs: T0 });
    return s;
  }

  // @spec: prompts/BP-14-linkedin-helper.md "linkedin_actions pasted (method=extension); daily count +1 (assisted pastes only)"
  it("a pasted report writes linkedin_actions pasted, method extension, the extension version and consent; the count rises by 1", async () => {
    db = await openMemoryDb();
    const s = await accepted(db);
    expect(await pasteCountToday(db, s.ws, DAY_START)).toBe(0);
    const r = await recordExtensionPaste(db, ownerCtx(s.ws), { stepId: s.liSteps[0], extensionVersion: "1.0.0", idempotencyId: idem("p"), nowMs: T0 });
    expect(r.ok).toBe(true);
    expect(await stepStatus(db, s.liSteps[0])).toBe("pasted");
    const row = (await liActions(db, s.liSteps[0])).find((x) => x.action === "pasted")!;
    expect(row).toMatchObject({ method: "extension", extension_version: "1.0.0", consent_version: NOTICE_VERSION });
    expect(row.consent_at).not.toBeNull();
    expect(Number(row.daily_count)).toBe(1);
    expect(await pasteCountToday(db, s.ws, DAY_START)).toBe(1);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "daily count +1 (assisted pastes only)"
  it("copy-and-open uses never count toward the paste cap", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liSteps: 3 });
    for (const step of s.liSteps) await markCopied(db, ownerCtx(s.ws), { stepId: step, method: "copy_open", idempotencyId: idem("c"), nowMs: T0 });
    expect(await pasteCountToday(db, s.ws, DAY_START)).toBe(0);
  });

  // @spec: docs/spec/GUARDRAILS_CODE.md "Assisted paste is off by default and on only after the user accepts the risk notice"
  it("a pasted report is refused when the notice was never accepted", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liStatus: "to_paste" });
    const r = await recordExtensionPaste(db, ownerCtx(s.ws), { stepId: s.liSteps[0], extensionVersion: "1.0.0", idempotencyId: idem("p"), nowMs: T0 });
    expect(r.ok).toBe(false);
    expect((await liActions(db)).filter((x) => x.action === "pasted")).toHaveLength(0);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "daily cap reached: only copy-and-open offered"
  it("paste #16 with the default cap is refused and logs no paste", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db, { liSteps: 16, emailSteps: 0 });
    await acceptAssistNotice(db, ownerCtx(s.ws), { understood: true, idempotencyId: idem("acc"), nowMs: T0 });
    for (let i = 0; i < 15; i++) {
      await db.query("update sequence_steps set status = 'to_paste' where id = $1", [s.liSteps[i]]);
      const ok = await recordExtensionPaste(db, ownerCtx(s.ws), { stepId: s.liSteps[i], extensionVersion: "1.0.0", idempotencyId: idem("p"), nowMs: T0 + i * 60_000 });
      expect({ i, ok: ok.ok }).toEqual({ i, ok: true });
    }
    await db.query("update sequence_steps set status = 'to_paste' where id = $1", [s.liSteps[15]]);
    const r16 = await recordExtensionPaste(db, ownerCtx(s.ws), { stepId: s.liSteps[15], extensionVersion: "1.0.0", idempotencyId: idem("p16"), nowMs: T0 + 20 * 60_000 });
    expect(r16.ok).toBe(false);
    expect(await pasteCountToday(db, s.ws, DAY_START)).toBe(15);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "The app sends the cap and today's count with each pending message"
  it("the pending message carries the step, the text with trailing newlines stripped, the cap and today's count", () => {
    const p = buildPending({ stepId: "step-1", text: `${MESSAGE}\n\n\r\n`, cap: 15, todayCount: 4 });
    expect(p).toEqual({ type: "pending", stepId: "step-1", text: MESSAGE, cap: 15, todayCount: 4 });
  });
});

describe("LI.cap.set (0–30)", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "user_settings.li_daily_cap; audit row"
  it("saves a limit in range with an audit row and refuses one out of range", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    expect(Number((await settingsRow(db)).li_daily_cap)).toBe(15);
    const before = await auditCount(db);
    expect((await setDailyCap(db, ownerCtx(s.ws), { cap: 20, idempotencyId: idem("cap") })).ok).toBe(true);
    expect(Number((await settingsRow(db)).li_daily_cap)).toBe(20);
    expect(await auditCount(db)).toBeGreaterThan(before);
    for (const bad of [31, -1, 2.5, Number.NaN]) {
      const r = await setDailyCap(db, ownerCtx(s.ws), { cap: bad, idempotencyId: idem("bad") });
      expect({ bad, ok: r.ok }).toEqual({ bad, ok: false });
    }
    expect(Number((await settingsRow(db)).li_daily_cap)).toBe(20);
    expect((await setDailyCap(db, ownerCtx(s.ws), { cap: 0, idempotencyId: idem("zero") })).ok).toBe(true);
    expect((await setDailyCap(db, ownerCtx(s.ws), { cap: 30, idempotencyId: idem("max") })).ok).toBe(true);
  });
});
