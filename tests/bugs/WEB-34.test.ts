import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, researchedAccount } from "../support/account-page";
import { fakeWeb, modelSeams, NOW, daysAgo } from "../support/research-engine";
import { classifyDomainPage } from "@/lib/research/domain-check";
import { runResearcher } from "@/lib/research/researcher";
import { readAccountPage } from "@/lib/accounts/page";

// WEB-34 (home BP-06): a parked, for-sale or expired domain is flagged and never researched as
// the company: 0 evidence rows from it.
//
// API fixed here: classifyDomainPage({ accountDomain, url, finalUrl?, text }) ->
// { kind: "ok" } | { kind: "redirected", to } | { kind: "parked" }; the researcher stops on
// anything but "ok" and the account page shows flags { parked, redirectedTo }.
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const PARKED = [
  "This domain is for sale! Buy acme.example today. Make an offer.",
  "acme.example is parked free, courtesy of a domain registrar. Get this domain.",
  "The domain acme.example may be for sale. Click here to inquire about this domain.",
];

describe("WEB-34 parked and for-sale domains", () => {
  it("parking and for-sale pages are classified as parked; a normal page is ok", () => {
    // @spec: docs/spec/BUG_PREVENTION.md WEB-34 "Parked-page detector (keywords, known parking hosts)"
    for (const text of PARKED) expect(classifyDomainPage({ accountDomain: "acme.example", url: "https://acme.example/", text }).kind).toBe("parked");
    expect(classifyDomainPage({ accountDomain: "acme.example", url: "https://acme.example/", finalUrl: "https://sedoparking.com/acme.example", text: "Loading" }).kind).toBe("parked");
    expect(
      classifyDomainPage({ accountDomain: "acme.example", url: "https://acme.example/", text: "Acme helps finance teams close their books in days, not weeks. See pricing." }).kind,
    ).toBe("ok");
    // a company that sells domains is not itself parked because of one word
    expect(classifyDomainPage({ accountDomain: "acme.example", url: "https://acme.example/blog", text: "Our team wrote about how we chose our domain name in 2019." }).kind).toBe("ok");
  });

  it("given a parked-page fixture, research stores 0 evidence rows and the account is flagged", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md WEB-34 "Given a parked-page fixture, then 0 evidence rows"
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed", { domain: "parked.example", name: "Parked", unknown: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    const claims0 = await count(db, "select 1 from evidence_claims");
    const web = fakeWeb(db, s.ctx.ws, [{ url: "https://parked.example/", text: PARKED[0].replace(/acme/g, "parked"), publishedAt: daysAgo(1) }]);
    const out = await runResearcher(db, { research: web.client, sources: web.sources, qx: web.qx, ...modelSeams() }, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    expect(out.status).not.toBe("done");
    expect(await count(db, "select 1 from evidence_claims")).toBe(claims0);
    expect((await readAccountPage(db, s.ctx.ws, s.accountId)).flags.parked).toBe(true);
  });
});
