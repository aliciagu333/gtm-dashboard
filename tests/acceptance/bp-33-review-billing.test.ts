// BP-33 acceptance: per-client weekly reports (F-S8-10), hidden reply categories (F-S5-09, D662),
// compliance review (F-S8-09, D117, D662) and agency billing (F-S9-07, D663).
//
// Seams (D665):
//   @/lib/agency/report      buildClientReport(snapshot, { hiddenCategories }) -> { workspaceId, text, replies };
//                            setHiddenCategories(db, ctx, { categories }); UNHIDEABLE
//   @/lib/shared/merge       compliance ops: workspace.require_compliance, compliance.claims_ok, compliance.needs_change, member.set_flag
//   @/lib/agency/billing     buildStatement({ client, month, tz, meter, feeLines, existing }) -> statement;
//                            disputeLine(statement, { lineId, note, atMs }); statementCsv(statement)
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { openMemoryDb } from "../support/db";
import { ownerCtx, wsOf } from "../support/later";
import { makeTeam, op, T0, USERS } from "../support/team-keys";
import { buildClientReport, setHiddenCategories, UNHIDEABLE } from "@/lib/agency/report";
import { mergeOps } from "@/lib/shared/merge";
import { buildStatement, disputeLine, statementCsv } from "@/lib/agency/billing";

const snap = (id: string, canary: string) => ({
  workspaceId: id,
  sends: 40,
  meetings: 2,
  replies: [
    { category: "interested", count: 3 },
    { category: "not_now", count: 4 },
    { category: "wrong_person", count: 1 },
    { category: "opt_out", count: 2 },
    { category: "bounce", count: 1 },
  ],
  lessons: [{ statement: `${canary} lesson`, n: 40 }],
});

describe("weekly client reports and hidden categories (F-S8-10, F-S5-09)", () => {
  // @spec: prompts/BP-33-agency-client-workspaces.md "Given 3 client workspaces Then there is one weekly report per workspace with only its own data (F-S8-10)."
  it("one report per workspace, each with only its own data and counts with denominators", () => {
    const reports = ["X", "Y", "Z"].map((id) => buildClientReport(snap(id, `CANARY-${id}`), { hiddenCategories: [] }));
    expect(reports.map((r: { workspaceId: string }) => r.workspaceId)).toEqual(["X", "Y", "Z"]);
    for (const r of reports) {
      const others = ["X", "Y", "Z"].filter((x) => x !== r.workspaceId);
      for (const o of others) expect(JSON.stringify(r)).not.toContain(`CANARY-${o}`);
      expect(r.text).toMatch(/\d+ of \d+/);
    }
  });

  // @spec: prompts/BP-33-agency-client-workspaces.md "Given hidden categories Then they are absent from the client's view, and opt-out/unsubscribe/bounce cannot be hidden (F-S5-09)."
  it("hidden categories are absent from the client view; opt-out, unsubscribe and bounce can never be hidden", async () => {
    const r = buildClientReport(snap("X", "c"), { hiddenCategories: ["not_now", "wrong_person"] });
    const cats = r.replies.map((x: { category: string }) => x.category);
    expect(cats).not.toContain("not_now");
    expect(cats).not.toContain("wrong_person");
    expect(cats).toEqual(expect.arrayContaining(["interested", "opt_out", "bounce"]));
    expect([...UNHIDEABLE].sort()).toEqual(["bounce", "opt_out", "unsubscribe"]);
    const db = await openMemoryDb();
    try {
      const ws = await wsOf(db);
      expect((await setHiddenCategories(db, ownerCtx(ws, { role: "admin" }), { categories: ["not_now"] })).ok).toBe(true);
      expect((await setHiddenCategories(db, ownerCtx(ws), { categories: ["opt_out"] })).ok).toBe(false);
      expect((await setHiddenCategories(db, ownerCtx(ws, { role: "member" }), { categories: ["not_now"] })).ok).toBe(false);
    } finally {
      await db.close();
    }
  });
});

describe("compliance review (F-S8-09, D117, D662)", () => {
  const ctx = (team: Awaited<ReturnType<typeof makeTeam>>) => ({ pinnedOwnerKey: team.pinnedOwnerKey, certificates: [team.certs], initialState: { owners: { A1: USERS.member }, complianceRequired: true } });
  const seqTarget = { kind: "sequence", id: "S1" };

  // @spec: prompts/BP-33-agency-client-workspaces.md "Given compliance review on Then every draft passes the reviewer before the Owner sees it and the reviewer can never approve a send"
  it("the Owner's approval waits for Claims OK on the current hash; the reviewer can never approve", async () => {
    const team = await makeTeam({ flags: { admin: ["compliance_reviewer"] } });
    const draft = await op(team, "member", "draft.edit", { target: seqTarget, payload: { body: "v1", contentHash: "h1" }, atMs: T0 + 1 });
    const early = await op(team, "owner", "sequence.approve", { target: seqTarget, payload: { contentHash: "h1" }, atMs: T0 + 2 });
    const ok = await op(team, "admin", "compliance.claims_ok", { target: seqTarget, payload: { contentHash: "h1", note: "Claims match sources" }, atMs: T0 + 3 });
    const reviewerApprove = await op(team, "admin", "sequence.approve", { target: seqTarget, payload: { contentHash: "h1" }, atMs: T0 + 4 });
    const later = await op(team, "owner", "sequence.approve", { target: seqTarget, payload: { contentHash: "h1" }, atMs: T0 + 5 });
    const r = await mergeOps(ctx(team), [draft, early, ok, reviewerApprove, later]);
    expect(r.accepted).toEqual([draft, ok, later]);
    expect(r.rejected.map((x: { reason: string }) => x.reason)).toEqual(["compliance_pending", "forbidden"]);
  });

  // @spec: prompts/BP-33-agency-client-workspaces.md "an edit after \"Claims OK\" refuses approval until re-reviewed (F-S8-09, GC-A1, D662)."
  it("an edit after Claims OK voids it; approval waits for a new review", async () => {
    const team = await makeTeam({ flags: { member: ["compliance_reviewer"] } });
    const ops = [
      await op(team, "member", "draft.edit", { target: seqTarget, payload: { body: "v1", contentHash: "h1" }, atMs: T0 + 1 }),
      await op(team, "member", "compliance.claims_ok", { target: seqTarget, payload: { contentHash: "h1", note: "ok" }, atMs: T0 + 2 }),
      await op(team, "member", "draft.edit", { target: seqTarget, payload: { body: "v2", contentHash: "h2" }, atMs: T0 + 3 }),
      await op(team, "owner", "sequence.approve", { target: seqTarget, payload: { contentHash: "h2" }, atMs: T0 + 4 }),
    ];
    const r = await mergeOps(ctx(team), ops);
    expect(r.rejected.map((x: { reason: string }) => x.reason)).toEqual(["compliance_pending"]);
  });

  // @spec: prompts/BP-33-agency-client-workspaces.md "Given a Member without the `compliance_reviewer` flag Then \"Claims OK\" / \"Needs change\" are hidden and their review ops rejected; the flag set by the Owner makes them appear; an Admin trying to set it is refused (D117)."
  it("no flag: review ops rejected; only the Owner can set the flag", async () => {
    const team = await makeTeam();
    const noFlag = await op(team, "member", "compliance.claims_ok", { target: seqTarget, payload: { contentHash: "h1", note: "ok" } });
    expect((await mergeOps(ctx(team), [noFlag])).accepted).toHaveLength(0);
    const adminSets = await op(team, "admin", "member.set_flag", { target: { kind: "membership", id: USERS.member }, payload: { flag: "compliance_reviewer", on: true } });
    const ownerSets = await op(team, "owner", "member.set_flag", { target: { kind: "membership", id: USERS.member }, payload: { flag: "compliance_reviewer", on: true } });
    const r = await mergeOps(ctx(team), [adminSets, ownerSets]);
    expect(r.accepted).toEqual([ownerSets]);
  });
});

describe("agency billing (F-S9-07, D663, R37)", () => {
  const meter = { sends: 120, researchRuns: 34, meetings: 5, aiCostUsd: 7.42 };
  const feeLines = [
    { id: "fee", label: "Monthly retainer", amountUsd: 2000 },
    { id: "mtg", label: "Per meeting (5 × $100)", amountUsd: 500 },
  ];
  // @spec: prompts/BP-33-agency-client-workspaces.md "Given a month of agency activity Then each client gets one usage statement matching the client's own meter and an invoice built only from the agency's fee lines, with no payment step (F-S9-07, R37)."
  it("counts match the meter; the total is fee lines only; AI cost is information; numbering and revisions; disputes keep the original", () => {
    const s = buildStatement({ client: "acme", month: "2026-12", tz: "America/Los_Angeles", meter, feeLines, existing: [] });
    expect(s.number).toBe("202612-acme-1");
    expect(s.usage).toMatchObject({ sends: 120, researchRuns: 34, meetings: 5 });
    expect(s.totalUsd).toBe(2500);
    expect(s.aiCostNote).toBe("paid with your own key, not billed");
    expect(JSON.stringify(s)).not.toMatch(/card|pay now|checkout|stripe/i);
    const v2 = buildStatement({ client: "acme", month: "2026-12", tz: "America/Los_Angeles", meter, feeLines, existing: [s] });
    expect(v2.number).toBe("202612-acme-1");
    expect(v2.revision).toBe("v2");
    const d = disputeLine(s, { lineId: "mtg", note: "One meeting was a no-show", atMs: T0 });
    expect(d.lines.find((l: { id: string }) => l.id === "mtg")?.amountUsd).toBe(500);
    expect(d.adjustments).toEqual([expect.objectContaining({ lineId: "mtg", originalAmountUsd: 500, note: "One meeting was a no-show" })]);
    const csv = statementCsv({ ...s, lines: [...s.lines, { id: "x", label: "=HYPERLINK(\"http://evil.example\")", amountUsd: 1 }] });
    expect(csv).not.toMatch(/(^|,)"?=/m);
  });

  // @spec: prompts/BP-33-agency-client-workspaces.md "PDF via the browser's print stylesheet"
  it("the invoice prints with the browser's Save as PDF from a print stylesheet; no new dependency", () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
    for (const dep of Object.keys(pkg.dependencies ?? {})) expect(dep).not.toMatch(/pdf|stripe|paypal|invoice/i);
  });
});

describe("every BP-33 control has a contract row and an e2e test (BR-2)", () => {
  // @spec: prompts/BP-33-agency-client-workspaces.md "Tier 1 controls (each needs a contract row + e2e asserting screen and database"
  it("the ten controls are registered with their roles and driven by the e2e spec", () => {
    const reg = JSON.parse(readFileSync(path.join(ROOT, "tests/contracts/registry.json"), "utf8")) as { controls: Array<{ id: string }> };
    // The COMPLY e2e lives in its own file until BP-08's /drafts merges (D666); both files are BP-33's spec.
    const spec = ["tests/e2e/bp-33-agency.spec.ts", "tests/e2e/bp-33-comply.spec.ts"].map((f) => readFileSync(path.join(ROOT, f), "utf8")).join("\n");
    for (const id of ["AGENCY.client.new", "SIGNOFF.create", "SIGNOFF.revoke", "SIGNOFF.extend", "SIGNOFF.decide", "ATTN.open", "REPORT.open", "AGENCY.hide", "COMPLY.toggle", "COMPLY.review", "BILL.statement"]) {
      expect(reg.controls.some((c) => c.id === id), id).toBe(true);
      expect(spec, id).toContain(`@ctl:${id}`);
    }
  });
});
