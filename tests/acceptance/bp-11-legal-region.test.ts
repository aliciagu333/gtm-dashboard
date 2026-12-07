// BP-11 tests-first (tests-ahead draft, D441): legal identity and the setup tracker (F-S4-08,
// GC-F2), "Re:"/"Fwd:" on a first touch (GC-F2), the region gate (F-S4-09, GC-F3, D108) and the
// privacy text (SEC-49). BP-11 builds these checks; BP-12a's canSend enforces them.
//
// Module API these tests fix (BP-11):
//   @/lib/legal/identity       saveLegalIdentity(db, ctx, { legalEntity, postalAddress, privacyUrl, retentionMonths, idempotencyId })
//                              legalIdentityStatus(db, ws) -> { complete, missing: ("legal_entity" | "postal_address" | "privacy_url" | "retention_months")[] }
//   @/lib/setup/tracker        readSetupTracker(db, { ws, nowMs }) -> Array<{ key, label, done, fixHref }>
//   @/lib/compliance/readiness sendReadiness(db, { ws, stepId }) -> { ok, blocks: Array<{ code, message, fixHref? }>, notice: "eu" | "uk" | null, pixel: false }
//                                codes: legal_identity | first_touch_prefix | region_unknown | region_ca_no_proof | region_uk_sole_trader
//   @/lib/compliance/region    regionForCountry(iso2) -> Region;  regionQuestion(name) -> "Where is {name}?";  REGION_OPTIONS
//                              setPersonRegion(db, ctx, { personId, region, idempotencyId });  recordCaslProof(db, ctx, { personId, claimId, idempotencyId })
//   @/lib/legal/privacy-text   PRIVACY_TEXT, DATA_USE_NOTICE (rendered by the BP-09b /privacy page and the data-use notice)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedOutreach, seedLegalIdentity, ownerCtx, idem, auditCount, changeCounter, T0, LEGAL, type Region } from "../support/outreach";
import { seedClaim } from "../support/bp11";
import { saveLegalIdentity, legalIdentityStatus } from "@/lib/legal/identity";
import { readSetupTracker } from "@/lib/setup/tracker";
import { sendReadiness } from "@/lib/compliance/readiness";
import { regionForCountry, regionQuestion, REGION_OPTIONS, setPersonRegion, recordCaslProof } from "@/lib/compliance/region";
import { PRIVACY_TEXT, DATA_USE_NOTICE } from "@/lib/legal/privacy-text";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

/** RegExp match as a boolean (a bare `.test(` would read as a test to the spec-tag rail). */
const has = (re: RegExp, s: string) => re.exec(s) !== null;
const codes = (r: { blocks: Array<{ code: string }> }) => r.blocks.map((b) => b.code).sort();

describe("BP-11 legal identity (F-S4-08, GC-F2)", () => {
  it("saving the form writes legal_identity with an audit row; the tracker item turns done", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    expect((await legalIdentityStatus(db, ctx.ws)).complete).toBe(false);
    const r = await saveLegalIdentity(db, ctx, { ...LEGAL, idempotencyId: idem("legal") });
    expect(r.ok).toBe(true);
    expect(await legalIdentityStatus(db, ctx.ws)).toEqual({ complete: true, missing: [] });
    expect(await auditCount(db, "legal.save")).toBe(1);
    const tracker = await readSetupTracker(db, { ws: ctx.ws, nowMs: T0 });
    expect(tracker.find((t) => t.key === "identity")?.done).toBe(true);
  });

  for (const [field, key, word] of [
    ["legalEntity", "legal_entity", /name|company|entity/i],
    ["postalAddress", "postal_address", /address/i],
    ["privacyUrl", "privacy_url", /privacy/i],
  ] as const) {
    it(`a missing ${key} is refused with a message tied to that field, and nothing is written`, async () => {
      // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Missing field: message tied to it"
      db = await openMemoryDb();
      const ctx = await ownerCtx(db);
      const cc = await changeCounter(db);
      const r = await saveLegalIdentity(db, ctx, { ...LEGAL, [field]: "  ", idempotencyId: idem("legal") });
      expect(r).toMatchObject({ ok: false, code: "invalid" });
      if (!r.ok) expect(r.message).toMatch(word);
      expect(await changeCounter(db)).toBe(cc);
      expect((await legalIdentityStatus(db, ctx.ws)).missing).toContain(key);
    });
  }

  it("retention defaults to 12 months when left empty", async () => {
    // @spec: docs/design/FEATURES.md "retention period — default 12 months"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    const { retentionMonths: _r, ...rest } = LEGAL;
    expect((await saveLegalIdentity(db, ctx, { ...rest, idempotencyId: idem("legal") } as never)).ok).toBe(true);
    expect((await db.query<{ m: number }>("select retention_months as m from legal_identity")).rows[0].m).toBe(12);
  });

  it("with no legal identity every send check is blocked and the block links to the fix", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Given missing legal identity When anything is checked for sending Then it is blocked and the tracker links to the fix"
    db = await openMemoryDb();
    const o = await seedOutreach(db, { approve: true });
    const r = await sendReadiness(db, { ws: o.ws, stepId: o.steps[0].id });
    expect(r.ok).toBe(false);
    const legal = r.blocks.find((b) => b.code === "legal_identity");
    expect(legal).toBeDefined();
    const tracker = await readSetupTracker(db, { ws: o.ws, nowMs: T0 });
    const item = tracker.find((t) => t.key === "identity");
    expect(item?.done).toBe(false);
    expect(legal?.fixHref).toBe(item?.fixHref);
    expect(item?.fixHref).toMatch(/^\/[^/\\]/); // a same-origin path (SEC-12)
  });
});

describe("BP-11 setup tracker (F-S4-08)", () => {
  it("lists domain, authentication, reply capture, voice, ICP, region rules, identity, Claude key and backup, each with a fix link", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "the setup tracker (domain, authentication, reply capture, voice, ICP, region rules, identity, Claude key, backup), each blocker linking to its fix"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    const items = await readSetupTracker(db, { ws: ctx.ws, nowMs: T0 });
    const keys = items.map((i) => i.key);
    expect(keys).toEqual(expect.arrayContaining(["domain", "authentication", "reply_capture", "voice", "icp", "region_rules", "identity", "claude_key", "backup"]));
    for (const i of items) {
      expect({ key: i.key, label: i.label.length > 0, href: has(/^\/[^/\\]/, i.fixHref) }).toEqual({ key: i.key, label: true, href: true });
    }
  });

  it("offers the separate-domain warm-up as a 14–28-day task", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "separate-domain advice and a 14–28-day warm-up task"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    const warm = (await readSetupTracker(db, { ws: ctx.ws, nowMs: T0 })).find((i) => i.key === "warmup");
    expect(warm).toBeDefined();
    expect(warm?.label).toMatch(/14.28 days/);
  });
});

describe("BP-11 first touch never starts with Re: or Fwd: (GC-F2)", () => {
  for (const subject of ["Re: quick q", "RE: quick q", "Fwd: intro", "FW: intro", "  re:quick"]) {
    it(`a first touch "${subject}" is blocked; a follow-up may thread with Re:`, async () => {
      // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Given a first touch with a subject starting \"Re:\" or \"Fwd:\" Then it is blocked (GC-F2)"
      db = await openMemoryDb();
      await seedLegalIdentity(db);
      const o = await seedOutreach(db, { approve: true, steps: [{ subject }, { subject: "Re: quick q" }] });
      expect(codes(await sendReadiness(db, { ws: o.ws, stepId: o.steps[0].id }))).toContain("first_touch_prefix");
      expect(codes(await sendReadiness(db, { ws: o.ws, stepId: o.steps[1].id }))).not.toContain("first_touch_prefix");
    });
  }
});

describe("BP-11 region gate (F-S4-09, GC-F3, D108)", () => {
  async function readiness(person: { region: Region; ukSoleTrader?: boolean }) {
    db = await openMemoryDb();
    await seedLegalIdentity(db);
    const o = await seedOutreach(db, { approve: true, people: [{ name: "Dana Reyes", ...person }] });
    return { o, r: await sendReadiness(db, { ws: o.ws, stepId: o.steps[0].id }) };
  }

  it("a US recipient passes with no notice", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Given a US recipient Then the region check passes with no notice"
    const { r } = await readiness({ region: "us" });
    expect(r.ok).toBe(true);
    expect(r.notice).toBeNull();
    expect(r.pixel).toBe(false);
  });

  it("a Canadian recipient without CASL proof is blocked; with a recorded proof claim it passes", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "a Canadian recipient without CASL proof Then blocked"
    const { o, r } = await readiness({ region: "ca" });
    expect(codes(r)).toEqual(["region_ca_no_proof"]);
    const ctx = await ownerCtx(db!);
    const claimId = await seedClaim(db!, o.ws);
    expect((await recordCaslProof(db!, ctx, { personId: o.people[0].id, claimId, idempotencyId: idem("casl") })).ok).toBe(true);
    expect((await sendReadiness(db!, { ws: o.ws, stepId: o.steps[0].id })).ok).toBe(true);
  });

  it("a UK sole trader without consent is blocked; a UK company contact passes with the UK notice", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "a UK sole trader without consent Then blocked"
    const sole = await readiness({ region: "uk", ukSoleTrader: true });
    expect(codes(sole.r)).toEqual(["region_uk_sole_trader"]);
    await db?.close();
    const company = await readiness({ region: "uk", ukSoleTrader: false });
    expect(company.r.ok).toBe(true);
    expect(company.r.notice).toBe("uk");
    expect(company.r.pixel).toBe(false);
  });

  it("Portugal and Germany are both EU: the EU notice and no pixel, exactly the same (every member state)", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Given a recipient in Portugal Then the EU notice is added and no pixel, exactly as for Germany"
    const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
    for (const c of EU) expect({ c, r: regionForCountry(c) }).toEqual({ c, r: "eu" });
    expect(regionForCountry("GB")).toBe("uk");
    expect(regionForCountry("CA")).toBe("ca");
    expect(regionForCountry("US")).toBe("us");
    expect(regionForCountry("CH")).toBe("other");
    expect(regionForCountry("")).toBe("unknown");
    const { r } = await readiness({ region: regionForCountry("PT") });
    expect(r).toMatchObject({ ok: true, notice: "eu", pixel: false });
  });

  it("Other is treated as the strictest rules (notice, no pixel)", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Other = strictest"
    const { r } = await readiness({ region: "other" });
    expect(r.pixel).toBe(false);
    expect(r.notice).not.toBeNull();
  });

  it("an unknown region blocks and asks the Owner \"Where is {name}?\" (US / UK / EU / Canada / Other); the answer is stored with source owner", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Given an unknown region Then blocked and the Owner is asked \"Where is {name}?\""
    const { o, r } = await readiness({ region: "unknown" });
    expect(codes(r)).toEqual(["region_unknown"]);
    expect(r.blocks[0].message).toBe(regionQuestion("Dana Reyes"));
    expect(regionQuestion("Dana Reyes")).toBe("Where is Dana Reyes?");
    expect(REGION_OPTIONS.map((x) => x.label)).toEqual(["US", "UK", "EU", "Canada", "Other"]);
    const ctx = await ownerCtx(db!);
    expect((await setPersonRegion(db!, ctx, { personId: o.people[0].id, region: "us", idempotencyId: idem("region") })).ok).toBe(true);
    const p = await db!.query<{ region: string; src: string }>("select region, region_source as src from people where id = $1", [o.people[0].id]);
    expect(p.rows[0]).toEqual({ region: "us", src: "owner" });
    expect(await auditCount(db!, "region.set")).toBe(1);
    expect((await sendReadiness(db!, { ws: o.ws, stepId: o.steps[0].id })).ok).toBe(true);
  });

  it("the Owner's answer cannot be \"unknown\" or a made-up region", async () => {
    // @spec: docs/design/FEATURES.md "(US / UK / EU / Canada / Other)"
    const { o } = await readiness({ region: "unknown" });
    const ctx = await ownerCtx(db!);
    for (const region of ["unknown", "mars"]) {
      expect((await setPersonRegion(db!, ctx, { personId: o.people[0].id, region: region as never, idempotencyId: idem("region") })).ok).toBe(false);
    }
  });
});

describe("BP-11 privacy text and data-use notice (SEC-49)", () => {
  it("both name Anthropic and Google, say what each processes, and say the makers receive nothing", () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Given the privacy text and data-use notice Then both name Anthropic and Google and what each processes, and say the makers receive nothing"
    for (const [name, text] of [
      ["privacy", PRIVACY_TEXT],
      ["notice", DATA_USE_NOTICE],
    ] as const) {
      expect({ name, anthropic: has(/Anthropic/, text), google: has(/Google/, text) }).toEqual({ name, anthropic: true, google: true });
      expect({ name, ai: has(/\bAI\b|Claude/i, text), key: has(/your (own )?(AI |Anthropic )?key/i, text) }).toEqual({ name, ai: true, key: true });
      expect({ name, gmail: has(/Gmail/, text), drive: has(/Drive/, text) }).toEqual({ name, gmail: true, drive: true });
      expect({ name, makers: has(/(we|the makers)[^.]*(never|don.t|do not) (receive|see|get)|receive nothing/i, text) }).toEqual({ name, makers: true });
    }
  });
});
