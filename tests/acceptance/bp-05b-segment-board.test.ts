// BP-05b tests-first (tests-ahead draft): the segment board (F-S2-01) and the pre-seed
// Keep / Reframe / Kill decision (SCREENS_SPEC §5, STAGE_PLAYBOOKS §7, D171).
//
// Module API these tests fix for the builder:
//   @/lib/accounts/segments
//     segmentBoard(db, ws, { locale? }) -> { segments: SegmentCard[] } in created order, where
//       SegmentCard = { segmentId, hypothesis, killSignal, keepKillRule, state,
//                       accounts, firstTouched, floor, showDecision,
//                       counts: { replies, meetings, commitments } (each { n, of }),
//                       countLines: string[] }  e.g. "0 replies from 40 accounts"
//     countLine(n, noun, of, locale?) -> "0 replies from 40 accounts" (locale-formatted numbers)
//     decideSegment(db, ctx, { segmentId, decision: "keep" | "reframe" | "kill", idempotencyId })
//       -> ActionResult; segments.state keep | reframe | killed; one audit row "segment.decide"
//     undoSegmentDecision(db, ctx, { segmentId, idempotencyId }) -> back to the prior state
//   @/lib/ui/permissions  PERMISSIONS.decide_segment (Owner + Admin; Member, Viewer no)
//                         PERMISSIONS.accounts_mine_all (the Members' Mine / All toggle, BP-32)
// The floor counts the segment's accounts that got a first touch (D171); the fixture seeds
// first touches the way BP-12b records them (tests/support/accounts.ts).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import {
  addAccount,
  addAccounts,
  addSegment,
  count,
  idem,
  onlySegment,
  reframeFloor,
  seedFirstTouches,
  seedWorkspace,
  setReframeFloor,
} from "../support/accounts";
import { segmentBoard, countLine, decideSegment, undoSegmentDecision } from "@/lib/accounts/segments";
import { PERMISSIONS, can } from "@/lib/ui/permissions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const SEGMENTS = [
  { hypothesis: "Seed fintechs with a new head of finance", killSignal: "No meetings after 200 accounts" },
  { hypothesis: "Logistics firms hiring operations analysts", killSignal: "Fewer than 2 meetings per 100 accounts" },
  { hypothesis: "Clinics moving off paper intake", killSignal: "No replies from clinic owners after 100 accounts" },
];

describe("BP-05b segment board (F-S2-01)", () => {
  it("3 segments: each shows its hypothesis, kill signal and counts with denominators", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md AT1 "each segment shows its hypothesis, kill signal and counts with denominators (for example \"0 replies from 40 accounts\")"; FEATURES F-S2-01
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const ids: string[] = [];
    for (const s of SEGMENTS) ids.push(await addSegment(db, ctx.ws, s));
    await addAccounts(db, ctx, 40, ids[0], "fin");
    await addAccounts(db, ctx, 12, ids[1], "log");
    // the third segment has no accounts yet
    const board = await segmentBoard(db, ctx.ws);
    expect(board.segments.map((s) => s.hypothesis)).toEqual(SEGMENTS.map((s) => s.hypothesis));
    expect(board.segments.map((s) => s.killSignal)).toEqual(SEGMENTS.map((s) => s.killSignal));
    const [a, b, c] = board.segments;
    expect(a.accounts).toBe(40);
    expect(a.countLines).toContain("0 replies from 40 accounts");
    expect(a.countLines).toContain("0 meetings from 40 accounts");
    expect(a.counts.replies).toEqual({ n: 0, of: 40 });
    expect(a.counts.meetings).toEqual({ n: 0, of: 40 });
    expect(a.counts.commitments).toEqual({ n: 0, of: 40 });
    expect(b.countLines).toContain("0 replies from 12 accounts");
    expect(c.accounts).toBe(0);
    for (const line of c.countLines) expect(line).toMatch(/from 0 accounts$/);
    // pull signals are counts with a denominator: never a percentage or rate
    for (const s of board.segments) for (const line of s.countLines) expect(line).not.toMatch(/%|rate|score/i);
  });

  it("an account in no segment is not counted in any segment's denominator", async () => {
    // @spec: docs/spec/DATA_MODEL.md §3b accounts.segment_id; FEATURES F-S2-01 "counted per segment"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const seg = await addSegment(db, ctx.ws, SEGMENTS[0]);
    await addAccounts(db, ctx, 3, seg, "in");
    await addAccount(db, ctx, { domain: "loose.example" });
    const [s] = (await segmentBoard(db, ctx.ws)).segments;
    expect(s.accounts).toBe(3);
  });

  it("countLine formats numbers in the user's locale and uses singular nouns for 1", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-70 "Intl.NumberFormat with explicit locale"; docs/design/UI_COPY.md plain words
    expect(countLine(0, "replies", 40)).toBe("0 replies from 40 accounts");
    expect(countLine(1, "replies", 1, "en-US")).toBe("1 reply from 1 account");
    expect(countLine(1234, "meetings", 12345, "en-US")).toBe("1,234 meetings from 12,345 accounts");
    expect(countLine(1234, "meetings", 12345, "de-DE")).toBe("1.234 meetings from 12.345 accounts");
  });
});

describe("BP-05b pre-seed Keep / Reframe / Kill (SCREENS_SPEC §5, D171)", () => {
  it("the pre-seed header carries the hypothesis and its keep/kill rule from step 0", async () => {
    // @spec: docs/design/SCREENS_SPEC.md §5 "The header states the hypothesis and its keep/kill rule"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "pre_seed");
    const [s] = (await segmentBoard(db, ctx.ws)).segments;
    expect(s.hypothesis).toMatch(/small accounting firms/);
    expect(s.keepKillRule).toMatch(/2 of the first 80 accounts/);
  });

  it("the floor is BP-04b's pre-seed reframe_after_accounts (default 80)", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md scope "against the pre-seed reframe floor in BP-04b's stage_rules (default 80)" (D171)
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "pre_seed");
    expect(await reframeFloor(db, ctx.ws)).toBe(80);
    const [s] = (await segmentBoard(db, ctx.ws)).segments;
    expect(s.floor).toBe(80);
  });

  it("before the floor the decision is hidden; at the floor it appears (default 80, first touches only)", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md AT4 "past 2 batches (about 80 accounts) Then Keep / Reframe / Kill appears; before that it does not"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "pre_seed");
    const seg = await onlySegment(db, ctx.ws);
    const ids = await addAccounts(db, ctx, 85, seg, "ps");
    await seedFirstTouches(db, ctx.ws, ids, 79);
    let [s] = (await segmentBoard(db, ctx.ws)).segments;
    expect(s.accounts).toBe(85); // 85 accounts researched ...
    expect(s.firstTouched).toBe(79); // ... but only 79 touched: researched-only accounts do not count (D171)
    expect(s.showDecision).toBe(false);
    await seedFirstTouches(db, ctx.ws, ids.slice(79), 1);
    [s] = (await segmentBoard(db, ctx.ws)).segments;
    expect(s.firstTouched).toBe(80);
    expect(s.showDecision).toBe(true);
  });

  it("the floor follows an edited stage rule", async () => {
    // @spec: docs/design/STAGE_PLAYBOOKS.md §7 "all thresholds L, editable"; D171
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "pre_seed");
    await setReframeFloor(db, ctx, 5);
    const seg = await onlySegment(db, ctx.ws);
    const ids = await addAccounts(db, ctx, 6, seg, "ps");
    await seedFirstTouches(db, ctx.ws, ids, 4);
    expect((await segmentBoard(db, ctx.ws)).segments[0].showDecision).toBe(false);
    await seedFirstTouches(db, ctx.ws, ids.slice(4), 1);
    expect((await segmentBoard(db, ctx.ws)).segments[0]).toMatchObject({ floor: 5, firstTouched: 5, showDecision: true });
  });

  it("seed and Series A+ segments never show Keep / Reframe / Kill, however many touches", async () => {
    // @spec: docs/design/SCREENS_SPEC.md §5 "Pre-seed hypothesis tab ... Keep / Reframe / Kill"
    for (const stage of ["seed", "series_a_plus"] as const) {
      db = await openMemoryDb();
      const ctx = await seedWorkspace(db, stage);
      const seg = await addSegment(db, ctx.ws, SEGMENTS[0]);
      const ids = await addAccounts(db, ctx, 3, seg, "s");
      await seedFirstTouches(db, ctx.ws, ids, 3);
      expect((await segmentBoard(db, ctx.ws)).segments[0].showDecision).toBe(false);
      const r = await decideSegment(db, ctx, { segmentId: seg, decision: "keep", idempotencyId: idem("dec") });
      expect(r.ok).toBe(false);
      await db.close();
      db = null;
    }
  });

  for (const [decision, state] of [
    ["keep", "keep"],
    ["reframe", "reframe"],
    ["kill", "killed"],
  ] as const) {
    it(`past the floor, ${decision} sets segments.state = ${state} with one audit row; Undo restores it`, async () => {
      // @spec: prompts/BP-05b-accounts-screens.md SEG.decide "Segment state chip updates; Undo | segments.state; audit row"
      db = await openMemoryDb();
      const ctx = await seedWorkspace(db, "pre_seed");
      await setReframeFloor(db, ctx, 2);
      const seg = await onlySegment(db, ctx.ws);
      await seedFirstTouches(db, ctx.ws, await addAccounts(db, ctx, 2, seg, "ps"), 2);
      const audit0 = await count(db, "select 1 from audit_log where action = 'segment.decide'");
      const r = await decideSegment(db, ctx, { segmentId: seg, decision, idempotencyId: idem("dec") });
      expect(r.ok).toBe(true);
      expect((await db.query<{ s: string }>("select state as s from segments where id = $1", [seg])).rows[0].s).toBe(state);
      expect(await count(db, "select 1 from audit_log where action = 'segment.decide'")).toBe(audit0 + 1);
      expect((await segmentBoard(db, ctx.ws)).segments[0].state).toBe(state);
      const u = await undoSegmentDecision(db, ctx, { segmentId: seg, idempotencyId: idem("undo") });
      expect(u.ok).toBe(true);
      expect((await db.query<{ s: string }>("select state as s from segments where id = $1", [seg])).rows[0].s).toBe("active");
    });
  }

  it("before the floor the decision is refused by the action, not only hidden; nothing changes", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md SEG.decide "Before the floor: hidden"; ARCHITECTURE_V2_INTEGRITY shared action wrapper
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "pre_seed");
    const seg = await onlySegment(db, ctx.ws);
    await seedFirstTouches(db, ctx.ws, await addAccounts(db, ctx, 3, seg, "ps"), 3);
    const audit0 = await count(db, "select 1 from audit_log");
    const r = await decideSegment(db, ctx, { segmentId: seg, decision: "kill", idempotencyId: idem("dec") });
    expect(r.ok).toBe(false);
    expect((await db.query<{ s: string }>("select state as s from segments where id = $1", [seg])).rows[0].s).toBe("active");
    expect(await count(db, "select 1 from audit_log")).toBe(audit0);
  });

  it("the same decision twice with one idempotency id applies once", async () => {
    // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md idempotent actions (one audit row per decision)
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "pre_seed");
    await setReframeFloor(db, ctx, 1);
    const seg = await onlySegment(db, ctx.ws);
    await seedFirstTouches(db, ctx.ws, await addAccounts(db, ctx, 1, seg, "ps"), 1);
    const key = idem("dec");
    await decideSegment(db, ctx, { segmentId: seg, decision: "reframe", idempotencyId: key });
    await decideSegment(db, ctx, { segmentId: seg, decision: "reframe", idempotencyId: key });
    expect(await count(db, "select 1 from audit_log where action = 'segment.decide'")).toBe(1);
  });

  it("v1: a non-Owner role is forbidden by the wrapper; the map keeps Admin's right for BP-32", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md critical "every control here is the Owner's ... Keep their rules in the permissions map"; PERMISSIONS.md "Edit segments; Keep/Kill segment | ✓ | ✓ | – | –"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "pre_seed");
    await setReframeFloor(db, ctx, 1);
    const seg = await onlySegment(db, ctx.ws);
    await seedFirstTouches(db, ctx.ws, await addAccounts(db, ctx, 1, seg, "ps"), 1);
    for (const role of ["member", "viewer"] as const) {
      const r = await decideSegment(db, { ...ctx, role }, { segmentId: seg, decision: "kill", idempotencyId: idem("dec") });
      expect(r).toMatchObject({ ok: false, code: "forbidden" });
    }
    expect((await db.query<{ s: string }>("select state as s from segments where id = $1", [seg])).rows[0].s).toBe("active");
    expect(PERMISSIONS.decide_segment).toEqual({ owner: true, admin: true, member: false, viewer: false });
    expect(can("owner", "decide_segment")).toBe(true);
    // Mine / All is the Members' toggle (SCREENS_SPEC §5); it returns with BP-32 (D171)
    expect(can("member", "accounts_mine_all")).toBe(true);
    expect(can("viewer", "accounts_mine_all")).toBe(false);
  });
});
