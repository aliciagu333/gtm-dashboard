// BP-09b acceptance: "Report a problem" (SEC-52, DB-92). The report carries the app version,
// the browser and the redacted diagnostics log plus the founder's words; it is shown for review
// and leaves only through a prefilled GitHub issue link or "Copy" — never automatically. No key,
// token, email address or prospect name survives into it.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { recordDiagnostic, readDiagnostics } from "@/lib/db/diagnostics";
import {
  buildProblemReport,
  reportLinks,
  saveProblemReport,
  listProblemReports,
  ISSUE_LINK_MAX_CHARS,
} from "@/lib/ops/problem-report";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

// Key- and token-shaped canaries built with join() so the repo's secret scanner stays quiet (D156).
const KEY = ["sk", "ant", "api03", "FAKEREPORT"].join("-");
const TOKEN = ["ya29", "FAKEREPORTTOKEN"].join(".");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_2) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15";

async function seeded() {
  db = await openMemoryDb();
  const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
  await recordDiagnostic(db.raw, { code: "send_failed", context: { note: `key ${KEY} token ${TOKEN}`, to: "dana.reyes@acme.com" } });
  await recordDiagnostic(db.raw, { code: "research_done", context: { company: "Acme", person: "Dana Reyes" } });
  return { db, ws };
}

describe("BP-09b problem report contents (SEC-52, DB-92)", () => {
  // @spec: prompts/BP-09b-static-site-ops.md "Given a problem report Then it contains the version, browser and redacted log, and no key, token, email address or prospect name"
  it("holds version, browser, the log and the description, and none of the secrets or names", async () => {
    const { db } = await seeded();
    const r = buildProblemReport({
      version: "2026.12.10-1",
      userAgent: UA,
      diagnostics: await readDiagnostics(db.raw),
      description: `Sending stopped after I pasted ${KEY}; my email is founder@lane.dev and Dana Reyes never got it.`,
      redactNames: ["Dana Reyes", "Acme"],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const t = r.report.text;
    expect(t).toContain("2026.12.10-1");
    expect(t).toMatch(/Safari/);
    expect(t).toContain("send_failed");
    expect(t).toContain("research_done");
    expect(t).toMatch(/Sending stopped/);
    expect(t).not.toContain("sk-ant-");
    expect(t).not.toContain("ya29.");
    expect(t).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    expect(t).not.toContain("Dana Reyes");
    expect(t).not.toContain("Acme");
  });

  // @spec: prompts/BP-09b-static-site-ops.md "Nothing to report: the description field asks for one"
  it("an empty description asks for one instead of building a report", () => {
    for (const description of ["", "   \n "]) {
      const r = buildProblemReport({ version: "v", userAgent: UA, diagnostics: [], description, redactNames: [] });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.message).toMatch(/describe|what happened/i);
    }
  });

  // @spec: prompts/BP-09b-static-site-ops.md "then opens a prefilled GitHub issue or copies the text — nothing is sent automatically"
  it("opens a prefilled GitHub issue on the public repo; nothing is sent by the app", () => {
    const r = buildProblemReport({ version: "v1", userAgent: UA, diagnostics: [], description: "The deck is blank.", redactNames: [] });
    if (!r.ok) throw new Error("expected a report");
    const links = reportLinks(r.report);
    const u = new URL(links.issueUrl);
    expect(u.origin + u.pathname).toBe("https://github.com/aliciagu333/gtm-dashboard/issues/new");
    expect(u.searchParams.get("body")).toContain("The deck is blank.");
    expect(links.truncated).toBe(false);
    expect(links.copyText).toBe(r.report.text);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "A report too long for a prefilled link (about 6 000 characters) is shortened in the link and the full text is offered through \"Copy\""
  it("a long report is shortened in the link, and Copy keeps the full text", () => {
    const long = "The queue froze. ".repeat(800);
    const r = buildProblemReport({ version: "v1", userAgent: UA, diagnostics: [], description: long, redactNames: [] });
    if (!r.ok) throw new Error("expected a report");
    const links = reportLinks(r.report);
    expect(ISSUE_LINK_MAX_CHARS).toBeGreaterThanOrEqual(5_000);
    expect(ISSUE_LINK_MAX_CHARS).toBeLessThanOrEqual(7_000);
    expect(links.issueUrl.length).toBeLessThanOrEqual(ISSUE_LINK_MAX_CHARS);
    expect(links.truncated).toBe(true);
    expect(new URL(links.issueUrl).searchParams.get("body")).toMatch(/Copy/i); // says the rest is in Copy
    expect(links.copyText).toBe(r.report.text);
    expect(links.copyText.length).toBeGreaterThan(long.length - 1);
  });
});

describe("BP-09b HELP.report contract row: saved locally with an audit row (BR-2)", () => {
  // @spec: prompts/BP-09b-static-site-ops.md "Report saved locally; audit row"
  it("saving keeps the redacted report on this device and writes one audit row with no report text", async () => {
    const { db, ws } = await seeded();
    const r = buildProblemReport({
      version: "v1",
      userAgent: UA,
      diagnostics: await readDiagnostics(db.raw),
      description: "Reply from dana.reyes@acme.com not captured",
      redactNames: [],
    });
    if (!r.ok) throw new Error("expected a report");
    const saved = await saveProblemReport(db, { role: "owner", ws, actorId: null }, r.report, { via: "copy" });
    expect(saved.ok).toBe(true);
    const list = await listProblemReports(db);
    expect(list).toHaveLength(1);
    expect(list[0].text).toBe(r.report.text);
    const audit = await db.query<{ action: string; detail: unknown }>("select action, detail from audit_log where action like 'help.report%'");
    expect(audit.rows).toHaveLength(1);
    expect(JSON.stringify(audit.rows[0].detail)).not.toContain("not captured");
    expect(JSON.stringify(audit.rows)).not.toContain("acme.com");
  });

  // @spec: prompts/BP-09b-static-site-ops.md "| HELP.report | \"Report a problem\" → review → \"Open GitHub issue\" / \"Copy\" | Owner |"
  it("only the Owner can file a report (the contract row lists Owner only)", async () => {
    const { db, ws } = await seeded();
    const r = buildProblemReport({ version: "v1", userAgent: UA, diagnostics: [], description: "x happened", redactNames: [] });
    if (!r.ok) throw new Error("expected a report");
    const res = await saveProblemReport(db, { role: "viewer", ws, actorId: null }, r.report, { via: "issue" });
    expect(res.ok).toBe(false);
    expect(await listProblemReports(db)).toHaveLength(0);
  });
});
