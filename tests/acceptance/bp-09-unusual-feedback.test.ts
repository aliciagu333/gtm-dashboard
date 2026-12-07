// BP-09 acceptance: forced pause on unusual items (F-S3-15), deck feedback (F-S3-18), plain
// messages for typed failures (UI-13, UI-16) and the shared approve policy (UI-49).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence, seedMailbox, count } from "../support/approval";
import { approveSequence, markEvidenceOpened, getApprovalView } from "@/lib/approval/approve";
import { unusualReasons, UNUSUAL_LABELS } from "@/lib/approval/unusual";
import { approvedToast, deckCounter, approvalMessage } from "@/lib/approval/feedback";
import { canApprove } from "@/lib/approval/policy";
import { createFakeSuppression } from "../support/contracts/suppression";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const plain = {
  segmentNew: false,
  claimFields: ["news_event"],
  knownClaimFields: ["news_event", "hiring"],
  recipientTitle: "Head of Support",
  firstTouch: true,
  recipientRegion: "US",
  bodies: ["Hi Dana, saw the support team is doubling. Worth a short chat?"],
  inboundInfluenced: false,
  mailboxDomainHasSent: true,
};

describe("unusual items (F-S3-15)", () => {
  // @spec: prompts/BP-09-owner-approval.md "Forced pause on unusual items (F-S3-15): new segment, new claim type, first touch to C-level, EU/UK/CA recipient, price or money claim, draft influenced by inbound content, new sending domain"
  it("each of the seven unusual items is detected, and a plain draft has none", () => {
    expect(unusualReasons(plain)).toEqual([]);
    expect(unusualReasons({ ...plain, segmentNew: true })).toEqual(["new_segment"]);
    expect(unusualReasons({ ...plain, claimFields: ["funding"] })).toEqual(["new_claim_type"]);
    for (const t of ["CEO", "Chief Revenue Officer", "Co-founder & CTO", "COO"]) {
      expect(unusualReasons({ ...plain, recipientTitle: t }), t).toEqual(["c_level_first_touch"]);
    }
    expect(unusualReasons({ ...plain, recipientTitle: "CEO", firstTouch: false })).toEqual([]);
    expect(unusualReasons({ ...plain, recipientTitle: "Director of Customer Success" })).toEqual([]);
    for (const r of ["DE", "FR", "IE", "GB", "UK", "CA"]) expect(unusualReasons({ ...plain, recipientRegion: r }), r).toEqual(["eu_uk_ca_recipient"]);
    for (const b of ["It costs $49 a month.", "Plans from €500.", "Our pricing starts low.", "Save £2,000 a year."]) {
      expect(unusualReasons({ ...plain, bodies: [b] }), b).toEqual(["money_claim"]);
    }
    expect(unusualReasons({ ...plain, inboundInfluenced: true })).toEqual(["inbound_influenced"]);
    expect(unusualReasons({ ...plain, mailboxDomainHasSent: false })).toEqual(["new_sending_domain"]);
    for (const k of ["new_segment", "new_claim_type", "c_level_first_touch", "eu_uk_ca_recipient", "money_claim", "inbound_influenced", "new_sending_domain"]) {
      expect(typeof UNUSUAL_LABELS[k as keyof typeof UNUSUAL_LABELS]).toBe("string");
    }
  });

  // @spec: prompts/BP-09-owner-approval.md "Given an unusual item When the Owner has not opened its evidence Then Approve is disabled (F-S3-15)."
  it("a CEO first touch cannot be approved until the evidence is opened; opening it is recorded", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { title: "CEO" });
    const view = await getApprovalView(db, s.ws, s.sequenceId);
    expect(view.unusual).toContain("c_level_first_touch");
    expect(view.approveEnabled).toBe(false);
    const blocked = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    expect(blocked).toMatchObject({ ok: false, code: "evidence_not_opened" });
    expect(await count(db, "select * from approvals")).toBe(0);
    expect((await markEvidenceOpened(db, approverCtx(s.ws), { sequenceId: s.sequenceId })).ok).toBe(true);
    expect((await db.query<{ opened_evidence: boolean }>("select opened_evidence from review_actions where subject_id = $1", [s.sequenceId])).rows.some((r) => r.opened_evidence)).toBe(true);
    expect((await getApprovalView(db, s.ws, s.sequenceId)).approveEnabled).toBe(true);
    expect((await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 })).ok).toBe(true);
  });

  // @spec: docs/DECISIONS.md "\"new sending domain\" = the mailbox's domain has no sent `sends` row yet"
  it("a mailbox whose domain has never sent makes the item unusual; one prior sent row clears it", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    await seedMailbox(db, s.ws, { address: "founder@newdomain.example.com" });
    expect((await getApprovalView(db, s.ws, s.sequenceId)).unusual).toContain("new_sending_domain");
    await db.close();
    db = await openMemoryDb();
    const t = await seedSequence(db);
    await seedMailbox(db, t.ws, { address: "founder@lane.example.com", sentBefore: true });
    expect((await getApprovalView(db, t.ws, t.sequenceId)).unusual).not.toContain("new_sending_domain");
  });
});

describe("deck feedback (F-S3-18)", () => {
  // @spec: prompts/BP-09-owner-approval.md "Given every approval Then the toast names the day, time in the recipient's zone and the person, and Undo works until the first send; every Skip has a reason (F-S3-18)."
  it("the toast names the weekday and time in the recipient's zone and the person", () => {
    // Thursday 2026-12-10 17:10 UTC is 9:10 am in Los Angeles and 12:10 pm in New York.
    const at = Date.parse("2026-12-10T17:10:00Z");
    expect(approvedToast({ personName: "Jane Doe", firstSendAtMs: at, zone: "America/Los_Angeles" })).toBe("Approved. First email Thursday 9:10 am their time to Jane Doe. Undo");
    expect(approvedToast({ personName: "Jane Doe", firstSendAtMs: at, zone: "America/New_York" })).toBe("Approved. First email Thursday 12:10 pm their time to Jane Doe. Undo");
  });

  // @spec: docs/design/SCREENS_SPEC.md "The counter reads \"2 of 5 · 1 approved\"."
  it("the counter reads '2 of 5 · 1 approved'", () => {
    expect(deckCounter({ position: 2, total: 5, approved: 1 })).toBe("2 of 5 · 1 approved");
    expect(deckCounter({ position: 1, total: 1, approved: 0 })).toBe("1 of 1 · 0 approved");
  });

  // @spec: prompts/BP-09-owner-approval.md "Changed since shown: \"This changed. Review again\"; network failure: nothing marked approved"
  it("typed failures map to their own plain words (UI-13, UI-16)", () => {
    expect(approvalMessage("stale_version")).toBe("This changed. Review again");
    expect(approvalMessage("suppressed")).toBe("Recipient opted out");
    expect(approvalMessage("already_sent")).toBe("Already sent – can't undo");
    expect(approvalMessage("already_approved")).toMatch(/already approved/i);
    expect(approvalMessage("evidence_not_opened")).toMatch(/check this one/i);
  });

  // @spec: docs/spec/BUG_PREVENTION.md "Given a suppressed recipient, when approved, then the UI shows \"Recipient opted out\" (code `suppressed`)"
  it("approving a sequence to a suppressed recipient returns suppressed and writes nothing", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    // The suppression check is BP-05a's (CT-1 contract); approval takes it as an injected seam.
    const suppression = createFakeSuppression();
    const email = (await db.query<{ email: string }>("select email from people where id = $1", [s.personId])).rows[0].email;
    await suppression.suppress(s.ws, { email }, "reply_opt_out");
    const r = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 }, { suppression });
    expect(r).toMatchObject({ ok: false, code: "suppressed", message: "Recipient opted out" });
    expect(await count(db, "select * from approvals")).toBe(0);
  });
});

describe("one approve policy for screen and worker (UI-49, UI-09)", () => {
  // @spec: docs/spec/BUG_PREVENTION.md "Role×state matrix test: for each role and item state, UI enabled ⇔ the wrapper allows (v1: Owner; BP-32 adds the other roles)"
  it("canApprove: only the Owner, only ready or re-approvable items, unusual only after evidence, with a reason otherwise", () => {
    const states = ["ready", "approved", "blocked_after_edit", "sent"] as const;
    for (const role of ["owner", "admin", "member", "viewer"] as const) {
      for (const state of states) {
        for (const evidenceOpened of [true, false]) {
          for (const unusual of [[], ["money_claim"]]) {
            const r = canApprove({ role }, { state, unusual, evidenceOpened });
            const expected = role === "owner" && (state === "ready" || state === "blocked_after_edit") && (unusual.length === 0 || evidenceOpened);
            expect(r.allowed, `${role}/${state}/${evidenceOpened}/${unusual}`).toBe(expected);
            if (!r.allowed) expect(r.reason.length).toBeGreaterThan(0);
          }
        }
      }
    }
  });
});
