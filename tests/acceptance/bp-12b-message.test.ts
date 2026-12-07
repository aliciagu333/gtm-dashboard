// BP-12b tests-first (tests-ahead draft, D461): the final message builder. MIME and headers
// (List-Unsubscribe mailto and the BP-11 footer line, our Message-ID and X-GTM-Id from BP-03e),
// the footer in the text part before any quoted text, threading on the same mailbox (EM-60), and
// a missing footer blocked before hand-off (EM-65).
//
// Module API these tests fix (BP-12b):
//   @/lib/send/message  buildFinalMessage({ from, to, subject, text, messageId, gtmId, dateMs, inReplyTo?, references?, quoted? })
//                         -> { ok: true; raw: string; encoded: string; bytes: number } | { ok: false; code: "FOOTER_MISSING" | "TOO_LARGE" | "BAD_RECIPIENT"; message }
//                         The footer is BP-11's optOutFooter(from); `raw` is RFC 5322 with CRLF; `encoded` is base64url of raw.
//                       buildStepMessage(db, { stepId, nowMs }) -> same result plus { threadId: string | null; inReplyTo: string | null; references: string[] }
//                       MAX_REFERENCES = 21
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, MIN, FOUNDER, type GateWorld } from "../support/sched";
import { stepStatus } from "../support/outreach";
import { scheduleApproved, runSchedulerTick } from "@/lib/schedule/scheduler";
import { buildFinalMessage, buildStepMessage, MAX_REFERENCES } from "@/lib/send/message";
import { OPT_OUT_LINE } from "@/lib/compliance/optout";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

const base = {
  from: FOUNDER,
  to: "dana@example.com",
  subject: "Quick question about onboarding at Acme",
  text: "Hi Dana, saw your onboarding docs. Worth a call?",
  messageId: "<m1.gtm@example.com>",
  gtmId: "send-1",
  dateMs: Date.parse("2026-12-07T17:00:00Z"),
};

function headersOf(raw: string): Record<string, string> {
  const head = raw.slice(0, raw.indexOf("\r\n\r\n"));
  const out: Record<string, string> = {};
  for (const line of head.replace(/\r\n[ \t]+/g, " ").split("\r\n")) {
    const i = line.indexOf(":");
    out[line.slice(0, i).toLowerCase()] = line.slice(i + 1).trim();
  }
  return out;
}

function bodyOf(raw: string): string {
  return raw.slice(raw.indexOf("\r\n\r\n") + 4);
}

describe("BP-12b the final message (EM-07, EM-08, EM-13)", () => {
  it("carries our Message-ID, X-GTM-Id, List-Unsubscribe mailto, one recipient and the footer in the text", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Final message builder: MIME, headers (List-Unsubscribe mailto and the footer line from BP-11, our Message-ID and X-GTM-Id from BP-03e), footer in the text part, threading."
    const m = buildFinalMessage(base);
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    const h = headersOf(m.raw);
    expect(h["message-id"]).toBe("<m1.gtm@example.com>");
    expect(h["x-gtm-id"]).toBe("send-1");
    expect(h["list-unsubscribe"]).toBe(`<mailto:${FOUNDER}?subject=unsubscribe>`);
    expect(h.to).toBe("dana@example.com");
    expect(h.cc ?? "").toBe("");
    expect(h.bcc ?? "").toBe("");
    expect(m.raw).toContain(OPT_OUT_LINE);
    expect(Buffer.from(m.encoded, "base64url").toString("utf8")).toBe(m.raw);
    expect(m.encoded).not.toMatch(/[+/]/);
    expect(m.raw.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("refuses a second recipient or a header-injection attempt", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "has exactly one recipient"
    expect(buildFinalMessage({ ...base, to: "dana@example.com, lee@example.com" })).toMatchObject({ ok: false, code: "BAD_RECIPIENT" });
    expect(buildFinalMessage({ ...base, to: "dana@example.com\r\nBcc: x@evil.example" })).toMatchObject({ ok: false, code: "BAD_RECIPIENT" });
  });
});

describe("BP-12b the footer stays before any quoted text (EM-65)", () => {
  it("with quoted text, the footer and opt-out line come before the quote", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "keeps the footer in the plain-text part before any quoted text"
    const m = buildFinalMessage({ ...base, quoted: "On Mon, Dana wrote:\n> Tell me more" });
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    const body = bodyOf(m.raw);
    expect(body.indexOf(OPT_OUT_LINE)).toBeGreaterThan(-1);
    expect(body.indexOf(OPT_OUT_LINE)).toBeLessThan(body.indexOf("> Tell me more"));
  });

  it("a signature or manual edit that removes the footer is blocked before hand-off", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given a signature or manual edit that removes the footer Then the message is blocked before hand-off (EM-65)."
    w = await zoneWorld("America/Los_Angeles");
    await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    // The Owner's edit replaces the legal identity's postal address with nothing: no footer can be built.
    await w.rig.db.raw.query("update legal_identity set postal_address = ''");
    await w.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [w.o.steps[0].id, w.rig.clock.now]);
    const built = await buildStepMessage(w.rig.db, { stepId: w.o.steps[0].id, nowMs: w.rig.clock.now });
    expect(built).toMatchObject({ ok: false });
    await runSchedulerTick(w.rig.db, w.deps());
    expect(w.rig.fake.sendCount()).toBe(0);
    expect(await stepStatus(w.rig.db, w.o.steps[0].id)).not.toBe("sent");
  });
});

describe("BP-12b follow-ups thread on the same mailbox (EM-60)", () => {
  it("step 2 carries In-Reply-To and References to step 1's Message-ID, the same thread and the same subject", async () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "Given a follow-up Then it carries In-Reply-To and References to the first email's Message-ID on the same mailbox and keeps its subject (EM-60)."
    w = await zoneWorld("America/Los_Angeles");
    await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    await w.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [w.o.steps[0].id, w.rig.clock.now]);
    await runSchedulerTick(w.rig.db, w.deps());
    const first = (await w.rig.db.query<{ message_id: string; thread_id: string }>("select message_id, thread_id from sends where step_id = $1", [w.o.steps[0].id])).rows[0];
    expect(first.message_id).toMatch(/^<.+@.+>$/);

    const b = await buildStepMessage(w.rig.db, { stepId: w.o.steps[1].id, nowMs: w.rig.clock.now });
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    expect(b.inReplyTo).toBe(first.message_id);
    expect(b.references).toEqual([first.message_id]);
    expect(b.threadId).toBe(first.thread_id);
    const h = headersOf(b.raw);
    expect(h["in-reply-to"]).toBe(first.message_id);
    expect(h.references).toBe(first.message_id);
    expect(h.subject).toBe("Quick question about onboarding at Acme");

    w.rig.clock.now += MIN;
    await w.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [w.o.steps[1].id, w.rig.clock.now]);
    await runSchedulerTick(w.rig.db, w.deps());
    const sent = w.rig.fake.messages.filter((m) => m.labelIds.includes("SENT"));
    expect(sent.length).toBe(2);
    expect(sent[1].threadId).toBe(sent[0].threadId);
    expect(sent[1].headers["in-reply-to"]).toBe(first.message_id);
  });

  it("a long thread keeps References to at most 21 ids", () => {
    // @spec: prompts/BP-12b-scheduler-sequences-pause.md "the final message is valid (base64url, CRLF, line and header limits, size)"
    const refs = Array.from({ length: 30 }, (_, i) => `<r${i}.gtm@example.com>`);
    const m = buildFinalMessage({ ...base, inReplyTo: refs[29], references: refs });
    expect(MAX_REFERENCES).toBe(21);
    expect(m.ok).toBe(true);
    if (!m.ok) return;
    const ids = headersOf(m.raw).references.split(/\s+/);
    expect(ids.length).toBeLessThanOrEqual(21);
    expect(ids[0]).toBe(refs[0]);
    expect(ids[ids.length - 1]).toBe(refs[29]);
  });
});
