// EM-57 (re-test at BP-33, D662): the per-domain cap stays per client mailbox domain. Three mailboxes
// on one client domain share one daily cap; another client's domain does not count against it.
import { describe, expect, it } from "vitest";
import { domainCapUse } from "@/lib/agency/gates";

describe("EM-57 per-domain cap across a client's mailboxes", () => {
  it("sums sends by primary domain, including subdomains, and never across clients", () => {
    const sends = [
      { mailbox: "a@acme.example", count: 12 },
      { mailbox: "b@mail.acme.example", count: 10 },
      { mailbox: "c@acme.example", count: 9 },
      { mailbox: "x@bright.example", count: 25 },
    ];
    expect(domainCapUse(sends, "acme.example")).toEqual({ used: 31, cap: 30, over: true });
    expect(domainCapUse(sends, "bright.example")).toEqual({ used: 25, cap: 30, over: false });
  });
});
