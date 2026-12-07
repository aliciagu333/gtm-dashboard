// Contracts wave CT-W (D203): in-memory fakes of every new seam and the conformance suites that
// each fake now, and each home prompt's real module later (tests/unit/contracts/<name>.real.test.ts),
// must pass. One file for the whole wave keeps the fakes next to each other.
import { describe, it, expect } from "vitest";
import type { ApprovalsReader, ApprovalSubject, LiveApproval } from "../../../src/lib/contracts/approvals";
import { GATE_CHECKS, type GateCheckId, type GateDecision, type SendGate } from "../../../src/lib/contracts/send-gate";
import { LEGAL_IDENTITY_REQUIRED, type LegalIdentity, type LegalIdentityReader } from "../../../src/lib/contracts/legal-identity";
import type { FounderNotification, FounderNotifier, StoredNotification } from "../../../src/lib/contracts/notify";
import { EVENT_TYPES, type EventLog, type LearningEvent, type StoredEvent } from "../../../src/lib/contracts/events";
import type { DraftInput, DraftInputReader, ProofPolicy } from "../../../src/lib/contracts/draft-input";
import type { MeetingView, MeetingsReader } from "../../../src/lib/contracts/meetings";
import type { DealView, DealsReader } from "../../../src/lib/contracts/deals";
import type { ReplyIntentReader, TriagedReply } from "../../../src/lib/contracts/replies";
import { CANARY_MAX_SHARE, type CanaryHealth, type LearningCanary } from "../../../src/lib/contracts/learning-canary";
import type { ProofPermission } from "../../../src/lib/contracts/enums";

const WS = "ws_1";
/** Method names of an object and its class (not Object.prototype's own helpers). */
const methodNames = (o: object): string[] => {
  const proto = Object.getPrototypeOf(o) as object | null;
  const fromProto = proto && proto !== Object.prototype ? Object.getOwnPropertyNames(proto) : [];
  return [...Object.keys(o), ...fromProto].filter((n) => n !== "constructor");
};
const key = (ws: string, s: ApprovalSubject) => `${ws}|${s.type}|${s.id}`;

// ---------- approvals-read (home BP-09) ----------
export function createFakeApprovals(seed: Array<{ ws: string; approval: LiveApproval; undone?: boolean }>): ApprovalsReader {
  const live = new Map<string, LiveApproval>();
  for (const { ws, approval, undone } of seed) if (!undone) live.set(key(ws, approval.subject), approval);
  return {
    async live(ws, subject) {
      return live.get(key(ws, subject)) ?? null;
    },
    async coversCurrentContent(ws, subject, hash) {
      return live.get(key(ws, subject))?.contentHash === hash;
    },
  };
}

export const sampleApproval = (id: string, hash: string): LiveApproval => ({
  approvalId: `ap_${id}`,
  subject: { type: "sequence", id },
  subjectVersion: 1,
  contentHash: hash,
  method: "single",
  approvedAt: "2026-12-07T10:00:00.000Z",
});

export function approvalsConformance(
  label: string,
  make: (seed: Array<{ ws: string; approval: LiveApproval; undone?: boolean }>) => Promise<ApprovalsReader>,
): void {
  describe(`CT-W approvals-read contract: ${label}`, () => {
    it("nothing is approved until the Owner approves it", async () => {
      const r = await make([]);
      expect(await r.live(WS, { type: "sequence", id: "seq_1" })).toBeNull();
      expect(await r.coversCurrentContent(WS, { type: "sequence", id: "seq_1" }, "h1")).toBe(false);
    });
    it("a live approval covers exactly the content hash it was made on (GC-A2)", async () => {
      const r = await make([{ ws: WS, approval: sampleApproval("seq_1", "h1") }]);
      expect((await r.live(WS, { type: "sequence", id: "seq_1" }))?.contentHash).toBe("h1");
      expect(await r.coversCurrentContent(WS, { type: "sequence", id: "seq_1" }, "h1")).toBe(true);
      expect(await r.coversCurrentContent(WS, { type: "sequence", id: "seq_1" }, "h2")).toBe(false);
    });
    it("an undone approval no longer counts, and approvals never leak across workspaces or subject types", async () => {
      const r = await make([{ ws: WS, approval: sampleApproval("seq_1", "h1"), undone: true }, { ws: "ws_2", approval: sampleApproval("seq_2", "h2") }]);
      expect(await r.live(WS, { type: "sequence", id: "seq_1" })).toBeNull();
      expect(await r.live(WS, { type: "sequence", id: "seq_2" })).toBeNull();
      expect(await r.live("ws_2", { type: "reply", id: "seq_2" })).toBeNull();
    });
    it("offers no way to write an approval (only approve_* in the worker can, GC-A6)", async () => {
      const r = await make([]);
      expect(methodNames(r).filter((n) => /approve|insert|create|write|set/i.exec(n) !== null)).toEqual([]);
    });
  });
}

// ---------- send-gate (home BP-12a) ----------
/** A gate whose checks the test sets; anything not set passes. Unknown counts as failure. */
export function createFakeSendGate(o: {
  outcomes?: Partial<Record<GateCheckId, "pass" | "fail" | "unknown">>;
  capLeft?: number;
}): SendGate {
  return {
    async canSend(): Promise<GateDecision> {
      for (const c of GATE_CHECKS) {
        const r = o.outcomes?.[c] ?? "pass";
        if (r !== "pass") return { ok: false, check: c, reason: `Blocked by ${c}`, unknown: r === "unknown" };
      }
      return { ok: true };
    },
    async capLeftToday() {
      return Math.max(0, o.capLeft ?? 10);
    },
  };
}

export function sendGateConformance(
  label: string,
  make: (o: { outcomes?: Partial<Record<GateCheckId, "pass" | "fail" | "unknown">>; capLeft?: number }) => Promise<SendGate>,
): void {
  describe(`CT-W send-gate contract: ${label}`, () => {
    it("every check passing lets the item send", async () => {
      expect(await (await make({})).canSend(WS, { stepId: "st_1" })).toEqual({ ok: true });
    });
    it("a failed or unknown check holds the item with that check named and a plain reason (fail closed)", async () => {
      for (const c of GATE_CHECKS) {
        for (const r of ["fail", "unknown"] as const) {
          const d = await (await make({ outcomes: { [c]: r } })).canSend(WS, { stepId: "st_1" });
          expect(d).toMatchObject({ ok: false, check: c, unknown: r === "unknown" });
          expect(d.ok === false && d.reason.trim().length > 0).toBe(true);
        }
      }
    });
    it("the first failing check in GATE_CHECKS order is the one reported", async () => {
      const d = await (await make({ outcomes: { cap: "fail", suppression: "fail" } })).canSend(WS, { stepId: "st_1" });
      expect(d).toMatchObject({ ok: false, check: "suppression" });
    });
    it("cap left today is never negative", async () => {
      expect(await (await make({ capLeft: -3 })).capLeftToday(WS)).toBe(0);
    });
  });
}

// ---------- legal-identity-read (home BP-07) ----------
export const sampleIdentity: LegalIdentity = {
  senderName: "Sam Founder",
  companyName: "Example Co",
  postalAddress: "1 Main St, Springfield",
  privacyUrl: "https://example.com/privacy",
  replyToEmail: "sam@example.com",
};

export function createFakeLegalIdentity(byWs: Record<string, Partial<LegalIdentity>>): LegalIdentityReader {
  const full = (p: Partial<LegalIdentity>) => LEGAL_IDENTITY_REQUIRED.every((k) => (p[k] ?? "").trim() !== "");
  return {
    async current(ws) {
      const p = byWs[ws];
      return p && full(p) ? ({ ...p } as LegalIdentity) : null;
    },
    async missing(ws) {
      const p = byWs[ws] ?? {};
      return LEGAL_IDENTITY_REQUIRED.filter((k) => (p[k] ?? "").trim() === "").map(String);
    },
  };
}

export function legalIdentityConformance(label: string, make: (byWs: Record<string, Partial<LegalIdentity>>) => Promise<LegalIdentityReader>): void {
  describe(`CT-W legal-identity-read contract: ${label}`, () => {
    it("no identity saved: current is null and every required field is missing", async () => {
      const r = await make({});
      expect(await r.current(WS)).toBeNull();
      expect((await r.missing(WS)).length).toBe(LEGAL_IDENTITY_REQUIRED.length);
    });
    it("a complete identity is returned whole and nothing is missing", async () => {
      const r = await make({ [WS]: sampleIdentity });
      expect(await r.current(WS)).toEqual(sampleIdentity);
      expect(await r.missing(WS)).toEqual([]);
    });
    it("a blank postal address makes the identity incomplete (GC-F2: nothing sends)", async () => {
      const r = await make({ [WS]: { ...sampleIdentity, postalAddress: "  " } });
      expect(await r.current(WS)).toBeNull();
      expect((await r.missing(WS)).length).toBe(1);
    });
  });
}

// ---------- notify-founder (home BP-09) ----------
export function createFakeNotifier(): FounderNotifier {
  const rows: Array<StoredNotification & { ws: string }> = [];
  return {
    async notify(ws, n: FounderNotification) {
      if (n.link !== undefined && !n.link.startsWith("/")) throw new Error("links must be in-app paths");
      const id = `n_${rows.length + 1}`;
      rows.push({ ...n, id, ws, createdAt: "1970-01-01T00:00:00.000Z", readAt: null });
      return { id };
    },
    async unread(ws) {
      return rows.filter((r) => r.ws === ws && r.readAt === null).map(({ ws: _w, ...r }) => r);
    },
    async markRead(ws, id) {
      const r = rows.find((x) => x.ws === ws && x.id === id);
      if (r) r.readAt = "1970-01-01T00:00:00.001Z";
    },
  };
}

export function notifierConformance(label: string, make: () => Promise<FounderNotifier>): void {
  describe(`CT-W notify-founder contract: ${label}`, () => {
    it("a notification is stored unread for that workspace only, then marked read", async () => {
      const n = await make();
      const { id } = await n.notify(WS, { kind: "reply_positive", title: "Jane replied", link: "/replies?id=r1", safety: false });
      expect((await n.unread(WS)).map((x) => x.id)).toEqual([id]);
      expect(await n.unread("ws_2")).toEqual([]);
      await n.markRead(WS, id);
      expect(await n.unread(WS)).toEqual([]);
    });
    it("an outside link is refused: notifications only point into the app", async () => {
      const n = await make();
      await expect(n.notify(WS, { kind: "other", title: "x", link: "https://evil.example", safety: false })).rejects.toThrow();
    });
    it("the notification shape has no recipient: it always goes to the founder (D116, D118)", async () => {
      const n = await make();
      await n.notify(WS, { kind: "security", title: "Sign-in moved", safety: true });
      const [row] = await n.unread(WS);
      expect(Object.keys(row).filter((k) => /^(to|recipient|email|address|person)/i.exec(k) !== null)).toEqual([]);
    });
  });
}

// ---------- events-append (home BP-06) ----------
export function createFakeEventLog(): EventLog {
  const rows: Array<StoredEvent & { ws: string }> = [];
  return {
    async append(ws, e: LearningEvent) {
      if (!(EVENT_TYPES as readonly string[]).includes(e.type)) throw new Error(`unknown event type ${e.type}`);
      const id = `ev_${rows.length + 1}`;
      rows.push({ ...e, data: { ...e.data }, id, seq: rows.length + 1, ws });
      return { id };
    },
    async list(ws, filter) {
      return rows
        .filter((r) => r.ws === ws && (!filter?.types || filter.types.includes(r.type)) && (!filter?.accountId || r.accountId === filter.accountId))
        .map(({ ws: _w, ...r }) => ({ ...r, data: { ...r.data } }));
    },
  };
}

export const sampleEvent = (type: LearningEvent["type"], accountId = "acc_1"): LearningEvent => ({
  type,
  accountId,
  personId: null,
  actor: "user",
  data: {},
  occurredAt: "2026-12-07T10:00:00.000Z",
});

export function eventLogConformance(label: string, make: () => Promise<EventLog>): void {
  describe(`CT-W events-append contract: ${label}`, () => {
    it("events come back in append order, filtered by type and account, per workspace", async () => {
      const log = await make();
      await log.append(WS, sampleEvent("approve"));
      await log.append(WS, sampleEvent("skip", "acc_2"));
      await log.append("ws_2", sampleEvent("approve"));
      expect((await log.list(WS)).map((e) => e.type)).toEqual(["approve", "skip"]);
      expect((await log.list(WS, { types: ["skip"] })).map((e) => e.accountId)).toEqual(["acc_2"]);
      expect((await log.list(WS, { accountId: "acc_1" })).length).toBe(1);
    });
    it("an unknown event type is refused", async () => {
      const log = await make();
      await expect(log.append(WS, { ...sampleEvent("approve"), type: "made_up" as LearningEvent["type"] })).rejects.toThrow();
    });
    it("a returned event cannot change the stored log, and the log offers no update or delete", async () => {
      const log = await make();
      await log.append(WS, { ...sampleEvent("edit"), data: { field: "body" } });
      const [e] = await log.list(WS);
      e.data.field = "subject";
      expect((await log.list(WS))[0].data.field).toBe("body");
      expect(methodNames(log).filter((n) => /update|delete|remove|clear|edit/i.exec(n) !== null)).toEqual([]);
    });
  });
}

// ---------- draft-input + proof-policy (home BP-06) ----------
export function createFakeDraftInput(byAccount: Record<string, DraftInput>): DraftInputReader {
  return {
    async forAccount(_ws, accountId) {
      const d = byAccount[accountId];
      if (!d || d.whyThem.length === 0 || d.whyNow.length === 0) return null;
      return structuredClone(d);
    },
  };
}

export const sampleDraftInput = (accountId: string, whyNow = true): DraftInput => ({
  accountId,
  whyThem: [{ cardId: "c1", claim: "They sell to clinics", quote: "We serve 400 clinics", sourceUrl: "https://acme.example/about", fetchedAt: "2026-12-01T00:00:00.000Z", strength: "some" }],
  whyNow: whyNow
    ? [{ cardId: "c2", claim: "Hiring a RevOps lead", quote: "RevOps Lead (new)", sourceUrl: "https://acme.example/jobs", fetchedAt: "2026-12-05T00:00:00.000Z", strength: "some" }]
    : [],
  proof: [],
});

export function draftInputConformance(label: string, make: (byAccount: Record<string, DraftInput>) => Promise<DraftInputReader>): void {
  describe(`CT-W draft-input contract: ${label}`, () => {
    it("an account with sourced Why them and Why now gets its cards, each with a quote and source", async () => {
      const r = await make({ acc_1: sampleDraftInput("acc_1") });
      const d = await r.forAccount(WS, "acc_1");
      expect(d?.whyNow.every((c) => c.quote !== "" && c.sourceUrl.startsWith("https://"))).toBe(true);
    });
    it("an account without a sourced Why now, or unknown, gets nothing (never drafted)", async () => {
      const r = await make({ acc_1: sampleDraftInput("acc_1", false) });
      expect(await r.forAccount(WS, "acc_1")).toBeNull();
      expect(await r.forAccount(WS, "acc_x")).toBeNull();
    });
  });
}

/** DATA_MODEL proof_permission: named shows everything; logo hides the name in text; anonymized
 * shows only quote and metric without naming; none shows nothing. */
export const fakeProofPolicy: ProofPolicy = {
  allows(permission: ProofPermission, use) {
    if (permission === "named") return true;
    if (permission === "logo") return use !== "name";
    if (permission === "anonymized") return use === "quote" || use === "metric";
    return false;
  },
};

export function proofPolicyConformance(label: string, make: () => Promise<ProofPolicy>): void {
  describe(`CT-W proof-policy contract: ${label}`, () => {
    it("none allows nothing and anonymized never names or shows a logo", async () => {
      const p = await make();
      for (const use of ["name", "logo", "quote", "metric"] as const) expect(p.allows("none", use)).toBe(false);
      expect(p.allows("anonymized", "name")).toBe(false);
      expect(p.allows("anonymized", "logo")).toBe(false);
    });
    it("named allows every use", async () => {
      const p = await make();
      for (const use of ["name", "logo", "quote", "metric"] as const) expect(p.allows("named", use)).toBe(true);
    });
  });
}

// ---------- meetings-read (home BP-16) ----------
export function createFakeMeetings(rows: Array<MeetingView & { ws: string }>): MeetingsReader {
  const own = (ws: string) => rows.filter((r) => r.ws === ws).map(({ ws: _w, ...m }) => ({ ...m, personIds: [...m.personIds] }));
  return {
    async between(ws, from, to) {
      return own(ws)
        .filter((m) => m.startsAt >= from && m.startsAt < to)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    },
    async forAccount(ws, accountId) {
      return own(ws).filter((m) => m.accountId === accountId).sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    },
  };
}

export const sampleMeeting = (id: string, startsAt: string, ws = WS): MeetingView & { ws: string } => ({
  ws,
  meetingId: id,
  accountId: "acc_1",
  personIds: ["p_1"],
  startsAt,
  zone: "America/New_York",
  status: "booked",
  source: "booking_email",
});

export function meetingsConformance(label: string, make: (rows: Array<MeetingView & { ws: string }>) => Promise<MeetingsReader>): void {
  describe(`CT-W meetings-read contract: ${label}`, () => {
    it("between is half-open [from, to), sorted by start, per workspace (DB-63)", async () => {
      const r = await make([
        sampleMeeting("m2", "2026-12-08T15:00:00.000Z"),
        sampleMeeting("m1", "2026-12-08T09:00:00.000Z"),
        sampleMeeting("m3", "2026-12-09T00:00:00.000Z"),
        sampleMeeting("m4", "2026-12-08T10:00:00.000Z", "ws_2"),
      ]);
      expect((await r.between(WS, "2026-12-08T00:00:00.000Z", "2026-12-09T00:00:00.000Z")).map((m) => m.meetingId)).toEqual(["m1", "m2"]);
    });
    it("each meeting keeps its UTC start and the attendee's zone (JOB-24)", async () => {
      const r = await make([sampleMeeting("m1", "2026-12-08T09:00:00.000Z")]);
      const [m] = await r.forAccount(WS, "acc_1");
      expect(m.startsAt.endsWith("Z")).toBe(true);
      expect(m.zone).toBe("America/New_York");
    });
  });
}

// ---------- deals-read (home BP-17) ----------
export function createFakeDeals(rows: Array<DealView & { ws: string }>): DealsReader {
  const own = (ws: string) => rows.filter((r) => r.ws === ws).map(({ ws: _w, ...d }) => ({ ...d }));
  return {
    async open(ws) {
      return own(ws).filter((d) => d.stage !== "won" && d.stage !== "lost");
    },
    async forAccount(ws, accountId) {
      return own(ws).filter((d) => d.accountId === accountId);
    },
  };
}

export const sampleDeal = (id: string, stage: DealView["stage"], ws = WS): DealView & { ws: string } => ({
  ws,
  dealId: id,
  accountId: "acc_1",
  stage,
  closeDate: null,
  closeDateChanges: 0,
  lostReason: stage === "lost" ? "timing" : null,
  lastActivityAt: null,
});

export function dealsConformance(label: string, make: (rows: Array<DealView & { ws: string }>) => Promise<DealsReader>): void {
  describe(`CT-W deals-read contract: ${label}`, () => {
    it("open leaves out won and lost deals and other workspaces", async () => {
      const r = await make([sampleDeal("d1", "discovery"), sampleDeal("d2", "won"), sampleDeal("d3", "lost"), sampleDeal("d4", "proposal", "ws_2")]);
      expect((await r.open(WS)).map((d) => d.dealId)).toEqual(["d1"]);
      expect((await r.forAccount(WS, "acc_1")).length).toBe(3);
    });
  });
}

// ---------- reply-intents (home BP-15) ----------
export function createFakeReplyIntents(rows: Array<TriagedReply & { ws: string }>): ReplyIntentReader {
  return {
    async since(ws, from) {
      return rows
        .filter((r) => r.ws === ws && r.receivedAt >= from)
        .map(({ ws: _w, ...r }) => ({ ...r }))
        .sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
    },
  };
}

export function replyIntentsConformance(label: string, make: (rows: Array<TriagedReply & { ws: string }>) => Promise<ReplyIntentReader>): void {
  describe(`CT-W reply-intents contract: ${label}`, () => {
    it("replies since a time come back in order with their intent and human flag, per workspace", async () => {
      const base = { accountId: "acc_1", personId: "p_1", human: true } as const;
      const r = await make([
        { ws: WS, replyId: "r2", intent: "interested", receivedAt: "2026-12-07T12:00:00.000Z", ...base },
        { ws: WS, replyId: "r1", intent: "out_of_office", receivedAt: "2026-12-07T11:00:00.000Z", ...base, human: false },
        { ws: WS, replyId: "r0", intent: "unsure", receivedAt: "2026-12-01T00:00:00.000Z", ...base },
        { ws: "ws_2", replyId: "r9", intent: "interested", receivedAt: "2026-12-07T12:00:00.000Z", ...base },
      ]);
      const got = await r.since(WS, "2026-12-07T00:00:00.000Z");
      expect(got.map((x) => [x.replyId, x.intent, x.human])).toEqual([
        ["r1", "out_of_office", false],
        ["r2", "interested", true],
      ]);
    });
  });
}

// ---------- learning-canary (home BP-19) ----------
export function createFakeCanary(): LearningCanary {
  const running = new Map<string, { changeId: string; share: number }>();
  return {
    async start(ws, change, share) {
      if (!change.approvedBy) throw new Error("a change needs the Owner's approval (LG-4)");
      if (running.has(`${ws}|${change.bucket}`)) throw new Error("one change per bucket per cycle (LG-4)");
      running.set(`${ws}|${change.bucket}`, { changeId: change.changeId, share: Math.min(Math.max(share, 0), CANARY_MAX_SHARE) });
    },
    async share(ws, bucket) {
      return running.get(`${ws}|${bucket}`)?.share ?? 0;
    },
    shouldRollback(h: CanaryHealth) {
      return (
        (h.bounceRate ?? 0) > 0.01 ||
        (h.complaintRate ?? 0) >= 0.001 ||
        (h.ownerRejectRateDelta ?? 0) >= 0.15 ||
        (h.probWorse ?? 0) >= 0.9
      );
    },
    async rollback(ws, changeId) {
      for (const [k, v] of running) if (k.startsWith(`${ws}|`) && v.changeId === changeId) running.delete(k);
    },
  };
}

export function canaryConformance(label: string, make: () => Promise<LearningCanary>): void {
  describe(`CT-W learning-canary contract: ${label}`, () => {
    const healthy: CanaryHealth = { sends: 200, bounceRate: 0.005, complaintRate: 0, ownerRejectRateDelta: 0, probWorse: 0.3 };
    it("a canary never gets more than 20% of sends, and nothing runs until started", async () => {
      const c = await make();
      expect(await c.share(WS, "subject")).toBe(0);
      await c.start(WS, { changeId: "ch1", bucket: "subject", approvedBy: "u_owner" }, 0.5);
      expect(await c.share(WS, "subject")).toBeLessThanOrEqual(CANARY_MAX_SHARE);
      expect(await c.share(WS, "subject")).toBeGreaterThan(0);
    });
    it("no approver, or a second change in the same bucket, is refused (LG-4)", async () => {
      const c = await make();
      await expect(c.start(WS, { changeId: "ch0", bucket: "cta", approvedBy: "" }, 0.1)).rejects.toThrow();
      await c.start(WS, { changeId: "ch1", bucket: "subject", approvedBy: "u_owner" }, 0.1);
      await expect(c.start(WS, { changeId: "ch2", bucket: "subject", approvedBy: "u_owner" }, 0.1)).rejects.toThrow();
    });
    it("rollback triggers are exactly LG-5's", async () => {
      const c = await make();
      expect(c.shouldRollback(healthy)).toBe(false);
      expect(c.shouldRollback({ ...healthy, bounceRate: 0.011 })).toBe(true);
      expect(c.shouldRollback({ ...healthy, complaintRate: 0.001 })).toBe(true);
      expect(c.shouldRollback({ ...healthy, ownerRejectRateDelta: 0.15 })).toBe(true);
      expect(c.shouldRollback({ ...healthy, probWorse: 0.9 })).toBe(true);
    });
    it("after rollback the change gets no more sends", async () => {
      const c = await make();
      await c.start(WS, { changeId: "ch1", bucket: "subject", approvedBy: "u_owner" }, 0.2);
      await c.rollback(WS, "ch1", "bounces");
      expect(await c.share(WS, "subject")).toBe(0);
    });
  });
}
