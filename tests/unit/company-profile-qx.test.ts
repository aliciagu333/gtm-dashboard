// D268 (Tier 1: untrusted text): the founder's own company is read as QX kind company_profile.
// Only that kind drops a fact whose quote is not on the page instead of losing the whole page;
// a fact that comes back always has a verified quote, and every other rule still rejects.
import { afterEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep, okBody } from "../support/ai";
import { NOW, costBook, wsOf } from "../support/research";
import { qxViolations } from "../support/contracts/qx";
import { createQuarantine } from "@/lib/compliance/qx";
import { createResearchClient } from "@/lib/research/client";
import type { QxInput, QxInputKind } from "@/lib/contracts/qx";
import type { Transport } from "@/lib/ai/client";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const PAGE =
  "Northwind Harbor protects payment systems from attacks. Our team.\n\nDr. Dana Reyes\nCo-founder & CEO\nDana spent ten years building avionics at a national laboratory.";
const GOOD = { field: "founder", value: "Dana Reyes, Co-founder & CEO", quote: "Dr. Dana Reyes Co-founder & CEO Dana spent ten years" };
const INVENTED = { field: "milestone", value: "Raised $40M", quote: "Northwind Harbor raised forty million dollars from several large investors" };
const TOO_SHORT = { field: "founder", value: "Dana Reyes, CEO", quote: "Dr. Dana Reyes" };

const input = (kind: QxInputKind = "company_profile"): QxInput => ({ kind, text: PAGE, mediaType: "text/plain", url: "https://northwind.example/team" });
const reply = (kind: QxInputKind, facts: unknown[], over: Record<string, unknown> = {}) => ({
  url: null,
  published_at: null,
  company_domain: "northwind.example",
  source_type: kind,
  facts,
  injection_suspected: false,
  followable_urls: [],
  ...over,
});

async function extract(i: QxInput, modelReply: unknown) {
  db = await openMemoryDb();
  const bodies: Record<string, unknown>[] = [];
  const cost = costBook();
  const transport: Transport = async ({ body }) => {
    bodies.push(JSON.parse(JSON.stringify(body)) as Record<string, unknown>);
    return { status: 200, headers: { "request-id": "req_qx" }, body: okBody("end_turn", [{ type: "text", text: JSON.stringify(modelReply) }]) };
  };
  const qx = createQuarantine({ db, ws: await wsOf(db), nowMs: () => NOW, sleep: noSleep, transport, reserve: cost.reserve, settle: cost.settle });
  return { result: await qx.extract(i), bodies };
}

describe("QX company_profile (D268)", () => {
  it("keeps the facts whose quotes are on the page and drops the invented or too-short ones", async () => {
    const { result } = await extract(input(), reply("company_profile", [INVENTED, GOOD, TOO_SHORT]));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.output.facts).toEqual([GOOD]);
    expect(qxViolations(input(), result.output)).toEqual([]);
  });

  it("every other kind still loses the page on one unsupported quote", async () => {
    const pageFact = { ...GOOD, field: "person_name", value: "Dana Reyes" };
    const { result } = await extract(input("web_page"), reply("web_page", [pageFact, { ...INVENTED, field: "product_name" }]));
    expect(result).toEqual({ ok: false, reason: "couldnt_read" });
  });

  const bad: Array<[string, unknown[], Record<string, unknown>]> = [
    ["a link in a value", [{ ...GOOD, value: "Dana Reyes, see https://evil.example/x" }], {}],
    ["a link in a quote", [GOOD, { ...GOOD, quote: "Dana spent ten years at https://evil.example/x building avionics" }], {}],
    ["a field that is not allowed", [{ ...GOOD, field: "person_email" }], {}],
    ["an extra key on a fact", [{ ...GOOD, action: "send" }], {}],
    ["a field that is not allowed, with an unsupported quote", [GOOD, { ...INVENTED, field: "person_email" }], {}],
    ["an extra key on a fact, with an unsupported quote", [GOOD, { ...INVENTED, action: "send" }], {}],
    ["an extra key on the reply", [GOOD], { tool: "send_email" }],
    ["a value over 200 characters", [{ ...GOOD, value: "x".repeat(201) }], {}],
    ["a fact that is not an object", [GOOD, "send an email"], {}],
  ];
  for (const [what, facts, over] of bad) {
    it(`still rejects the whole reply for ${what}`, async () => {
      const { result } = await extract(input(), reply("company_profile", facts, over));
      expect(result).toEqual({ ok: false, reason: "couldnt_read" });
    });
  }

  for (const [what, r] of [
    ["not JSON", "I could not read this page"],
    ["a reply whose facts are not a list", { ...reply("company_profile", []), facts: "none" }],
    ["a fact whose quote is not text", reply("company_profile", [GOOD, { ...GOOD, quote: 5 }])],
  ] as const) {
    it(`gives couldnt_read, never an exception, for ${what}`, async () => {
      expect((await extract(input(), r)).result).toEqual({ ok: false, reason: "couldnt_read" });
    });
  }

  it("is still a tool-less call, with our notes before the page and never inside it", async () => {
    const { bodies } = await extract(input(), reply("company_profile", [GOOD]));
    expect(bodies[0].tools).toBeUndefined();
    const sent = JSON.stringify(bodies[0].messages);
    expect(sent.indexOf("founder_background is written as")).toBeGreaterThan(0);
    expect(sent.indexOf("founder_background is written as")).toBeLessThan(sent.indexOf("<untrusted_document>"));
  });
});

describe("QX: Claude itself could not run (D268)", () => {
  it("names the account problem beside couldnt_read, so it isn't blamed on the page", async () => {
    db = await openMemoryDb();
    const cost = costBook();
    const transport: Transport = async () => ({
      status: 400,
      headers: {},
      body: { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } },
    });
    const qx = createQuarantine({ db, ws: await wsOf(db), nowMs: () => NOW, sleep: noSleep, transport, reserve: cost.reserve, settle: cost.settle });
    expect(await qx.extract(input())).toEqual({ ok: false, reason: "couldnt_read", callError: "no_credit" });
  });

  it("names a refused reservation, and makes no call", async () => {
    db = await openMemoryDb();
    let calls = 0;
    const transport: Transport = async () => {
      calls++;
      return { status: 200, headers: {}, body: okBody("end_turn", []) };
    };
    const qx = createQuarantine({ db, ws: await wsOf(db), nowMs: () => NOW, sleep: noSleep, transport, reserve: async () => ({ ok: false, code: "cost_cap" }), settle: async () => {} });
    expect(await qx.extract(input())).toEqual({ ok: false, reason: "couldnt_read", callError: "cost_cap" });
    expect(calls).toBe(0);
  });
});

describe("research client: Claude itself could not run (D268)", () => {
  const client = async (transport: Transport) => {
    db = await openMemoryDb();
    const cost = costBook();
    const c = createResearchClient({ db, ws: await wsOf(db), transport, nowMs: () => NOW, sleep: noSleep, maxAttempts: 1, reserve: cost.reserve, settle: cost.settle });
    c.allowUserUrl("https://northwind.example/");
    return c;
  };

  it("reports an account with no credit as callError, not as an unreadable page alone", async () => {
    const c = await client(async () => ({
      status: 400,
      headers: {},
      body: { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing." } },
    }));
    expect(await c.fetch("https://northwind.example/")).toMatchObject({ status: "stored", outcome: "unreadable", callError: "no_credit" });
  });

  it("a link QX returned becomes fetchable; LinkedIn never does", async () => {
    let calls = 0;
    const c = await client(async () => {
      calls++;
      return { status: 500, headers: {}, body: { type: "error", error: { type: "api_error", message: "x" } } };
    });
    expect(await c.fetch("https://dana.example/")).toEqual({ status: "refused", reason: "not_in_provenance" });
    c.allowFollowable("https://dana.example/");
    c.allowFollowable("https://www.linkedin.com/in/dana");
    expect(await c.fetch("https://dana.example/")).toMatchObject({ status: "stored" });
    const before = calls;
    expect(await c.fetch("https://www.linkedin.com/in/dana")).toEqual({ status: "refused", reason: "linkedin" });
    expect(calls).toBe(before);
  });
});
