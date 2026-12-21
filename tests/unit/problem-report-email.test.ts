import { describe, it, expect } from "vitest";
import { buildProblemReport, feedbackAddress, reportLinks, MAIL_LINK_MAX_CHARS } from "@/lib/ops/problem-report";

// D261: beta feedback by email. The founder's own email app sends it; the link carries only the
// redacted report, and only to one plain address set at build time.
const report = (description: string) => {
  const r = buildProblemReport({ version: "abc", userAgent: "Firefox/140", diagnostics: [], description, redactNames: ["Dana Okafor"] });
  if (!r.ok) throw new Error("no report");
  return r.report;
};

describe("feedback by email (D261)", () => {
  it("no address set: no email link", () => {
    expect(reportLinks(report("It froze"), null).mailUrl).toBeNull();
    expect(feedbackAddress("")).toBeNull();
  });

  it("accepts one plain address only (no lists, no extra headers)", () => {
    expect(feedbackAddress(" beta@example.com ")).toBe("beta@example.com");
    for (const bad of ["a@example.com,b@example.com", "a@example.com?bcc=x@example.com", "not an address", "a@example.com\nBcc: x@example.com"]) {
      expect(feedbackAddress(bad), bad).toBeNull();
      expect(reportLinks(report("x"), bad).mailUrl, bad).toBeNull();
    }
  });

  it("the email holds the redacted report, addressed to the feedback address", () => {
    const l = reportLinks(report("Dana Okafor's card froze; my key sk-ant-api03-SECRETSECRET"), "beta@example.com");
    expect(l.mailUrl).toMatch(/^mailto:beta@example\.com\?subject=/);
    const body = decodeURIComponent(l.mailUrl!.split("&body=")[1]);
    expect(body).toContain("[name]");
    expect(body).not.toContain("Dana");
    expect(body).not.toContain("SECRETSECRET");
    expect(l.mailTruncated).toBe(false);
  });

  it("a long report is shortened to fit email apps, and Copy keeps all of it", () => {
    const long = "word ".repeat(2000);
    const l = reportLinks(report(long), "beta@example.com");
    expect(l.mailUrl!.length).toBeLessThanOrEqual(MAIL_LINK_MAX_CHARS);
    expect(l.mailTruncated).toBe(true);
    expect(decodeURIComponent(l.mailUrl!.split("&body=")[1])).toContain("shortened to fit the email");
    expect(l.copyText.length).toBeGreaterThan(9000);
  });
});
