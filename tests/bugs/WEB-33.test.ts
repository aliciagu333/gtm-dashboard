import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, idem, researchedAccount } from "../support/account-page";
import { fakeWeb, modelSeams, NOW, daysAgo } from "../support/research-engine";
import { classifyDomainPage, confirmRedirect } from "@/lib/research/domain-check";
import { runResearcher } from "@/lib/research/researcher";
import { readAccountPage } from "@/lib/accounts/page";

// WEB-33 (home BP-06; browser-first rewrite D132, D380): a domain that redirects to an acquirer
// or parent is flagged "redirected to X" for the Owner to confirm, and research stops until
// then; after confirmation evidence is tagged with the final domain. Step 1's spike decides
// whether the web fetch result carries the final URL; these tests cover both that and the
// text fallback (acquisition wording naming another registrable domain).
//
// API fixed here: classifyDomainPage (see WEB-34) and confirmRedirect(db, ctx, { accountId, idempotencyId }).
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("WEB-33 redirects to an acquirer", () => {
  it("a final URL on another registrable domain is a redirect; www or a subdomain is not", () => {
    // @spec: docs/spec/BUG_PREVENTION.md WEB-33 "Record the final URL where the web fetch result shows it"
    const base = { accountDomain: "acme.io", url: "https://acme.io/", text: "Welcome" };
    expect(classifyDomainPage({ ...base, finalUrl: "https://bigco.com/acme" })).toEqual({ kind: "redirected", to: "bigco.com" });
    expect(classifyDomainPage({ ...base, finalUrl: "https://www.acme.io/home" }).kind).toBe("ok");
    expect(classifyDomainPage({ ...base, finalUrl: "https://app.acme.io/login" }).kind).toBe("ok");
    expect(classifyDomainPage({ ...base, url: "https://acme.co.uk/", accountDomain: "acme.co.uk", finalUrl: "https://shop.acme.co.uk/" }).kind).toBe("ok");
  });

  it("text fallback: acquisition wording that names another domain is a redirect; the company acquiring others is not", () => {
    // @spec: docs/spec/BUG_PREVENTION.md WEB-33 "Otherwise flag when the fetched text or title names another company with acquisition wording (\"now part of\", \"acquired by\")"
    const at = (text: string) => classifyDomainPage({ accountDomain: "acme.io", url: "https://acme.io/", text });
    expect(at("Acme is now part of BigCo. Continue at bigco.com.")).toEqual({ kind: "redirected", to: "bigco.com" });
    expect(at("Acme has been acquired by BigCo (https://www.bigco.com/acme).")).toEqual({ kind: "redirected", to: "bigco.com" });
    expect(at("Acme acquired Beta Labs (betalabs.com) to grow its finance team.").kind).toBe("ok");
    expect(at("Acme helps finance teams. Integrates with bigco.com.").kind).toBe("ok");
  });

  it("research stops with a redirect flag and stores no evidence for Acme until the Owner confirms; afterwards evidence is tagged with the final domain", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md WEB-33 "Given a recorded fetch fixture where acme.io lands on bigco.com ..., then the account shows a redirect warning, no evidence is stored for Acme until the Owner confirms, and after confirmation evidence is tagged with the final domain"
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed", { domain: "acme.io", name: "Acme", unknown: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    const claims0 = await count(db, "select 1 from evidence_claims");
    expect(claims0).toBe(0);
    const pages = [
      { url: "https://acme.io/", text: "Acme is now part of BigCo. Continue at bigco.com for finance tools.", publishedAt: daysAgo(2) },
      {
        url: "https://bigco.com/acme",
        text: "BigCo Finance (formerly Acme) is hiring a reconciliation analyst for month-end close work.",
        publishedAt: daysAgo(2),
        facts: [{ field: "company_name", value: "BigCo Finance", quote: "BigCo Finance (formerly Acme) is hiring a reconciliation analyst for" }],
      },
    ];
    const web = fakeWeb(db, s.ctx.ws, pages);
    const seams = modelSeams();
    const first = await runResearcher(db, { research: web.client, sources: web.sources, qx: web.qx, ...seams }, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    expect(first.status).not.toBe("done");
    expect(await count(db, "select 1 from evidence_claims")).toBe(claims0);
    expect((await readAccountPage(db, s.ctx.ws, s.accountId)).flags.redirectedTo).toBe("bigco.com");

    expect((await confirmRedirect(db, s.ctx, { accountId: s.accountId, idempotencyId: idem("redir") })).ok).toBe(true);
    await runResearcher(db, { research: web.client, sources: web.sources, qx: web.qx, ...seams }, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    const subjects = await db.query<{ subject: string }>("select distinct subject from evidence_claims");
    expect(subjects.rows.map((r) => r.subject)).toEqual(["bigco.com"]);
  });
});
