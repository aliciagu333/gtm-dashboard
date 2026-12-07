// BP-14 flow (a): "Copy message and open LinkedIn" (F-S4-12, LI.copy_open) and its fallbacks
// (UI-57). The clipboard is written before the profile tab opens; the profile URL comes only from
// a founder-entered link or the company's own site (D101); the founder presses Send.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedLinkedIn, ownerCtx, idem, browserRecorder, stepStatus, liActions, auditCount, MESSAGE, PROFILE, T0 } from "../support/linkedin";
import { copyAndOpen, copyButtonLabel } from "@/lib/linkedin/copy-open";
import { profileUrlFor } from "@/lib/linkedin/profile-url";
import { markCopied } from "@/lib/linkedin/actions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("copy and open (F-S4-12, flow (a))", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "Then the text is in the clipboard before the profile tab opens, and the founder must press Send themselves (F-S4-12)"
  it("writes the clipboard first, then opens the profile with noopener, and tells the founder to press Send", async () => {
    const b = browserRecorder();
    const out = await copyAndOpen({ text: MESSAGE, profileUrl: PROFILE, clipboard: b.clipboard, open: b.open });
    expect(b.events.map((e) => e.kind)).toEqual(["clipboard", "open"]);
    expect(b.events[0].args).toEqual([MESSAGE]);
    expect(b.events[1].args).toEqual([PROFILE, "_blank", "noopener"]);
    expect(out.copied).toBe(true);
    expect(out.opened).toBe(true);
    expect(out.message).toBe("Copied. Paste it in the message box and press Send.");
    expect(out.fallback).toEqual({ showText: false, copyButton: false, openButton: false });
  });

  // @spec: docs/spec/LINKEDIN_HELPER.md "With no profile URL, the button becomes **Copy message**."
  it("with no profile URL the button reads 'Copy message' and nothing opens", async () => {
    expect(copyButtonLabel(PROFILE)).toBe("Copy message and open LinkedIn");
    expect(copyButtonLabel(null)).toBe("Copy message");
    const b = browserRecorder();
    const out = await copyAndOpen({ text: MESSAGE, profileUrl: null, clipboard: b.clipboard, open: b.open });
    expect(b.events.map((e) => e.kind)).toEqual(["clipboard"]);
    expect(out.copied).toBe(true);
    expect(out.opened).toBe(false);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "Given the clipboard permission denied or pop-ups blocked Then the founder sees what happened and separate Copy and Open buttons (UI-57)"
  it("clipboard denied: says so, shows the text to select and separate Copy and Open profile buttons", async () => {
    const b = browserRecorder({ clipboard: "denied" });
    const out = await copyAndOpen({ text: MESSAGE, profileUrl: PROFILE, clipboard: b.clipboard, open: b.open });
    expect(out.copied).toBe(false);
    expect(out.message).toMatch(/copy/i);
    expect(out.fallback).toEqual({ showText: true, copyButton: true, openButton: true });
    // The tab is not opened first: opening takes focus and the founder would lose the text.
    expect(b.events.filter((e) => e.kind === "open")).toHaveLength(0);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "Clipboard or pop-up blocked: message shown with \"Copy\" and \"Open profile\" separately"
  it("pop-up blocked: the text is copied, the founder is told the tab did not open, Open profile is offered", async () => {
    const b = browserRecorder({ popup: "blocked" });
    const out = await copyAndOpen({ text: MESSAGE, profileUrl: PROFILE, clipboard: b.clipboard, open: b.open });
    expect(out.copied).toBe(true);
    expect(out.opened).toBe(false);
    expect(out.message).toMatch(/pop-up|blocked|didn.t open/i);
    expect(out.fallback.openButton).toBe(true);
    expect(out.fallback.copyButton).toBe(true);
  });

  // @spec: docs/spec/LINKEDIN_HELPER.md "If the write fails, show the text in a selectable box with a Copy button."
  it("no clipboard API at all (insecure context) is handled like a denied clipboard", async () => {
    const b = browserRecorder({ clipboard: "missing" });
    const out = await copyAndOpen({ text: MESSAGE, profileUrl: PROFILE, clipboard: b.clipboard, open: b.open });
    expect(out.copied).toBe(false);
    expect(out.fallback.showText).toBe(true);
  });
});

describe("profile URL only from the founder or the company's own site (D101)", () => {
  // @spec: docs/DECISIONS.md "LinkedIn profile URL stored only if founder-entered or linked from the company's own site, never fetched or used as evidence"
  it("accepts a /in/ profile from an allowed origin and refuses everything else", () => {
    expect(profileUrlFor({ linkedinUrl: PROFILE, origin: "founder_entered" })).toBe(PROFILE);
    expect(profileUrlFor({ linkedinUrl: "https://www.linkedin.com/in/dana-reyes", origin: "public_page_link" })).toBe(PROFILE);
    expect(profileUrlFor({ linkedinUrl: PROFILE, origin: null })).toBeNull();
    expect(profileUrlFor({ linkedinUrl: PROFILE, origin: "search_result" })).toBeNull();
    expect(profileUrlFor({ linkedinUrl: null, origin: "founder_entered" })).toBeNull();
    for (const bad of ["https://lnkd.in/abc123", "javascript:alert(1)", "https://evil.example/in/dana", "https://www.linkedin.com/company/acme/"]) {
      expect({ bad, url: profileUrlFor({ linkedinUrl: bad, origin: "founder_entered" }) }).toEqual({ bad, url: null });
    }
  });
});

describe("LI.copy_open data: linkedin_actions copied, step to_paste, audit row", () => {
  // @spec: prompts/BP-14-linkedin-helper.md "linkedin_actions copied; step to_paste; audit row"
  it("records the copy through the action wrapper, with the message hash and never the text", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    const before = await auditCount(db);
    const r = await markCopied(db, ownerCtx(s.ws), { stepId: s.liSteps[0], method: "copy_open", idempotencyId: idem("copy"), nowMs: T0 });
    expect(r.ok).toBe(true);
    expect(await stepStatus(db, s.liSteps[0])).toBe("to_paste");
    const rows = await liActions(db, s.liSteps[0]);
    expect(rows.map((x) => x.action)).toContain("copied");
    const row = rows.find((x) => x.action === "copied")!;
    expect(row.method).toBe("copy_open");
    expect(String(row.message_hash)).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain(MESSAGE);
    expect(JSON.stringify(rows)).not.toContain("dana-reyes");
    expect(await auditCount(db)).toBeGreaterThan(before);
  });

  // @spec: docs/design/SCREENS_SPEC.md "You always press Send yourself (D83)"
  it("a copy sends nothing: no sends row, the step is not sent and the account is not moved", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    await markCopied(db, ownerCtx(s.ws), { stepId: s.liSteps[0], method: "copy_open", idempotencyId: idem("copy"), nowMs: T0 });
    const sends = await db.query<{ n: number }>("select count(*)::int as n from sends");
    expect(sends.rows[0].n).toBe(0);
    expect(await stepStatus(db, s.liSteps[0])).not.toMatch(/sent/);
  });

  // @spec: prompts/BP-14-linkedin-helper.md "every control here is the Owner's"
  it("only the Owner can record a copy (v1, D118)", async () => {
    db = await openMemoryDb();
    const s = await seedLinkedIn(db);
    const r = await markCopied(db, { role: "member", ws: s.ws, actorId: null }, { stepId: s.liSteps[0], method: "copy_open", idempotencyId: idem("copy"), nowMs: T0 });
    expect(r.ok).toBe(false);
    expect(await liActions(db)).toHaveLength(0);
  });
});
