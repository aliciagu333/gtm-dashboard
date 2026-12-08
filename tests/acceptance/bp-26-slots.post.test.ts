// Moved from bp-26-slots.test.ts (tests-first d26e19e), tests verbatim: BP-26 part 2 (D596), needs BP-15 (reply_drafts), BP-09 (approvals) and BP-12b (people.time_zone).
// Listed in tests/ci-exclusions.json needsProvider. Modules not on main yet load through a path tsc
// does not follow (top-level await), so typecheck passes before they exist.
// BP-26 acceptance (tests-first, tests-ahead draft): two proposed slots in a meeting-request draft
// (F-S5-04 Should, D594): the founder picks 2 times; they are shown and written in the prospect's
// zone as confirmed on the person (people.time_zone, BP-12b D461); a missing zone shows the founder's
// zone with "their zone unknown", never guessed from region; DST-safe; inside the prospect's work
// hours (Mon–Fri 08:00–18:00 local, BP-12b). No availability API, no new host or token.
//
// Module API these tests fix (BP-26):
//   @/lib/meetings/slots  proposeSlots({ slotsMs: number[], prospectZone: string | null, founderZone, nowMs })
//                           -> { ok: true, zone, zoneUnknown: boolean, lines: [string, string] }
//                            | { ok: false, code: "need_two" | "outside_work_hours" | "in_past", message }
//                         pickSlots(db, ctx, { draftId, slotsMs, founderZone, idempotencyId, nowMs }) -> ActionResult
//                           (reads the draft's person zone, rewrites the draft body, voids any approval of it)
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { openMemoryDb, type Db } from "../support/db";
import { FOUNDER_ZONE, draftBody, idem, liveApprovals, ownerCtx, seedAccount, seedMeetingRequestDraft, wallParts } from "../support/bp26";
const { proposeSlots, pickSlots } = (await import(/* @vite-ignore */ "../../src/lib/meetings/" + "slots")) as any;

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const LONDON = "Europe/London";
/** Monday 2027-03-22 12:00 UTC: the US is already on summer time (Mar 14), the UK not yet (Mar 28). */
const NOW = Date.parse("2027-03-22T12:00:00Z");
/** Friday 2027-03-26 10:00 London (GMT) and Monday 2027-03-29 10:00 London (BST): the clocks change in between. */
const FRI_10_LONDON = Date.parse("2027-03-26T10:00:00Z");
const MON_10_LONDON = Date.parse("2027-03-29T09:00:00Z");
const TEN = /\b10(?::00)?\s?(?:AM|a\.m\.)?(?!\d)/i;

describe("BP-26 proposed slots (F-S5-04)", () => {
  it("two slots across a DST change are both shown at 10:00 in the prospect's zone", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Slots appear in the prospect's zone across a DST change and say so when the zone is unknown"
    expect(wallParts(FRI_10_LONDON, LONDON).hm).toBe("10:00"); // fixture sanity
    expect(wallParts(MON_10_LONDON, LONDON).hm).toBe("10:00");
    const r = proposeSlots({ slotsMs: [FRI_10_LONDON, MON_10_LONDON], prospectZone: LONDON, founderZone: FOUNDER_ZONE, nowMs: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.zone).toBe(LONDON);
    expect(r.zoneUnknown).toBe(false);
    expect(r.lines).toHaveLength(2);
    expect(r.lines[0]).toMatch(/Fri/);
    expect(r.lines[0]).toMatch(/26/);
    expect(r.lines[1]).toMatch(/Mon/);
    expect(r.lines[1]).toMatch(/29/);
    for (const line of r.lines) {
      expect(line).toMatch(TEN);
      expect(line).not.toMatch(/\b0?9(:00)?\s?(AM|a\.m\.)?\b|\b0?[23](:00)?\s?(AM|a\.m\.)\b/i); // not UTC, not Los Angeles
      expect(line).not.toMatch(/their zone unknown/i);
    }
  });

  it("an unknown zone shows the slots in the founder's zone and says their zone unknown", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "unknown zone shows founder's zone with \"their zone unknown\""
    const founderTen1 = Date.parse("2027-03-23T17:00:00Z"); // Tue 10:00 Los Angeles (PDT)
    const founderTen2 = Date.parse("2027-03-24T17:00:00Z"); // Wed 10:00 Los Angeles
    const r = proposeSlots({ slotsMs: [founderTen1, founderTen2], prospectZone: null, founderZone: FOUNDER_ZONE, nowMs: NOW });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.zone).toBe(FOUNDER_ZONE);
    expect(r.zoneUnknown).toBe(true);
    for (const line of r.lines) expect(line).toMatch(TEN);
    expect(r.lines.join("\n")).toMatch(/their zone unknown/i);
  });

  it("exactly 2 times, in the future, inside the prospect's work hours (Mon–Fri 08:00–18:00)", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "DST-safe, inside work hours"
    const base = { prospectZone: LONDON, founderZone: FOUNDER_ZONE, nowMs: NOW };
    const codeOf = (slotsMs: number[]) => {
      const r = proposeSlots({ ...base, slotsMs });
      return r.ok ? "ok" : r.code;
    };
    expect(codeOf([FRI_10_LONDON])).toBe("need_two");
    expect(codeOf([FRI_10_LONDON, MON_10_LONDON, MON_10_LONDON + 3600_000])).toBe("need_two");
    expect(codeOf([FRI_10_LONDON, Date.parse("2027-03-29T06:00:00Z")])).toBe("outside_work_hours"); // 07:00 BST
    expect(codeOf([FRI_10_LONDON, Date.parse("2027-03-26T18:00:00Z")])).toBe("outside_work_hours"); // 18:00 GMT
    expect(codeOf([FRI_10_LONDON, Date.parse("2027-03-27T10:00:00Z")])).toBe("outside_work_hours"); // Saturday
    expect(codeOf([Date.parse("2027-03-22T10:00:00Z"), MON_10_LONDON])).toBe("in_past");
    expect(codeOf([FRI_10_LONDON, Date.parse("2027-03-29T07:00:00Z")])).toBe("ok"); // 08:00 BST is inside
  });

  it("Pick 2 times writes both into the draft in the prospect's zone and voids any approval of that draft", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "A proposed-slots edit that changes the draft body voids any approval"
    db = await openMemoryDb();
    const w = await seedAccount(db, { people: [{ region: "uk", timeZone: LONDON }] });
    const { draftId } = await seedMeetingRequestDraft(db, w, { approved: true });
    expect(await liveApprovals(db, draftId)).toBe(1);
    const r = await pickSlots(db, ownerCtx(w.ws), { draftId, slotsMs: [FRI_10_LONDON, MON_10_LONDON], founderZone: FOUNDER_ZONE, idempotencyId: idem("slots"), nowMs: NOW });
    expect(r.ok).toBe(true);
    const body = await draftBody(db, draftId);
    const lines = body.split("\n").filter((l) => TEN.exec(l));
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(body).not.toMatch(/their zone unknown/i);
    expect(await liveApprovals(db, draftId)).toBe(0); // a changed body voids any approval (GC-A2/GC-A3)
  });

  it("a UK person with no confirmed zone is never given London time: the draft says their zone unknown", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "unknown zone shows founder's zone with \"their zone unknown\""
    db = await openMemoryDb();
    const w = await seedAccount(db, { people: [{ region: "uk", timeZone: null }] });
    const { draftId } = await seedMeetingRequestDraft(db, w);
    const t1 = Date.parse("2027-03-23T17:00:00Z");
    const t2 = Date.parse("2027-03-24T17:00:00Z");
    expect((await pickSlots(db, ownerCtx(w.ws), { draftId, slotsMs: [t1, t2], founderZone: FOUNDER_ZONE, idempotencyId: idem("slots"), nowMs: NOW })).ok).toBe(true);
    expect(await draftBody(db, draftId)).toMatch(/their zone unknown/i);
  });

  it("uses no availability API, host or token: the slots module imports no network or calendar client", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "picked from the founder's own calendar"
    const src = readFileSync(path.join(ROOT, "src", "lib", "meetings", "slots.ts"), "utf8");
    expect(src).not.toMatch(/\bfetch\s*\(|https?:\/\/|googleapis|graph\.microsoft|freeBusy|calendar\/v3/i);
  });
});
