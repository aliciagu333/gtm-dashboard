// BP-13 acceptance (tests-first, tests-ahead draft): the suppression list screen's data side
// (F-S4-06): add (person, email or domain), safe CSV import with a preview, safe CSV export, and
// the do-not-contact list shown alongside the opt-out list. The screen itself is in
// tests/e2e/bp-13-suppression-health.spec.ts.
//
// Module API these tests fix:
//   @/lib/suppression/list  addEntry(db, ctx, { kind: "person" | "email" | "domain"; value: string }) -> ActionResult<{ already: boolean }>
//                           previewImport(csvText) -> { accepted: { kind: "email" | "domain"; value: string }[];
//                                                       rejected: { line: number; value: string; reason: string }[] }
//                           confirmImport(db, ctx, preview) -> ActionResult<{ added: number }>
//                           listEntries(db, ws) -> { list: "opt_out" | "do_not_contact"; person: string | null; email: string | null;
//                                                    domain: string | null; reason: string }[]
//                           exportCsv(db, ctx) -> ActionResult<string>
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, count, ownerCtx, seedPerson, seedSteps, stepStatuses } from "../support/optout";
import { addEntry, previewImport, confirmImport, listEntries, exportCsv } from "@/lib/suppression/list";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { pauseForWrongPerson, onAskForOwnerSent } from "@/lib/optout/wrong-person";

type Entry = { list: "opt_out" | "do_not_contact"; person: string | null; email: string | null; domain: string | null; reason: string };

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-13 suppression list (F-S4-06)", () => {
  // @spec: prompts/BP-13-optout-suppression-health.md "| SUPP.add |"
  it("adding an email suppresses it, cancels the person's queued steps and writes an audit row; adding again says so", async () => {
    const d = (db = await openMemoryDb());
    const p = await seedPerson(d);
    await seedSteps(d, p, ["scheduled"]);
    const audit0 = await count(d, "select 1 from audit_log");
    const r = await addEntry(d, ownerCtx(p.ws), { kind: "email", value: " Dana@Brightwell.example.com " });
    expect(r).toMatchObject({ ok: true, data: { already: false } });
    expect(await stepStatuses(d, p.personId)).toEqual(["cancelled"]);
    expect(await createSuppressionChecker(d).isSuppressed(p.ws, { email: p.email })).toBe(true);
    expect(await count(d, "select 1 from audit_log")).toBeGreaterThan(audit0);
    const again = await addEntry(d, ownerCtx(p.ws), { kind: "email", value: "dana@brightwell.example.com" });
    expect(again).toMatchObject({ ok: true, data: { already: true } });
    expect(await count(d, "select 1 from suppression_global")).toBe(1);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "Suppression screen: person, email, domain; CSV import (preview, accepted/rejected with reasons) and export (cells starting = + - @ neutralized); do-not-contact list beside the opt-out list."
  it("lists person, email and domain entries, with do-not-contact rows alongside opt-outs", async () => {
    const d = (db = await openMemoryDb());
    const p = await seedPerson(d);
    await addEntry(d, ownerCtx(p.ws), { kind: "person", value: p.personId });
    await addEntry(d, ownerCtx(p.ws), { kind: "domain", value: "harbor.example" });
    const wrong = await seedPerson(d, { email: "lee@harbor2.example", name: "Lee Park" });
    await pauseForWrongPerson(d, wrong.ws, wrong.personId, T0);
    await onAskForOwnerSent(d, wrong.ws, wrong.personId, T0);
    const rows: Entry[] = await listEntries(d, p.ws);
    expect(rows.some((r) => r.list === "opt_out" && r.email === p.email && r.person === "Dana Reyes")).toBe(true);
    expect(rows.some((r) => r.list === "opt_out" && r.domain === "harbor.example")).toBe(true);
    expect(rows.some((r) => r.list === "do_not_contact" && r.person === "Lee Park")).toBe(true);
    expect(rows.some((r) => r.list === "opt_out" && r.person === "Lee Park")).toBe(false);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "| SUPP.import |"
  it("import preview counts accepted and rejected rows with reasons; formulas stay text and are never accepted as addresses", () => {
    const csv = ["email", "jo@acme.example", "not-an-email", "=HYPERLINK(\"http://x\",\"y\")", "@SUM(A1)", "acme.example", ""].join("\n");
    const pv = previewImport(csv);
    expect(pv.accepted).toEqual([
      { kind: "email", value: "jo@acme.example" },
      { kind: "domain", value: "acme.example" },
    ]);
    expect(pv.rejected.map((r: { value: string }) => r.value)).toEqual(["not-an-email", "=HYPERLINK(\"http://x\",\"y\")", "@SUM(A1)"]);
    for (const r of pv.rejected as Array<{ reason: string }>) expect(r.reason.length).toBeGreaterThan(0);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "formulas stored as text |"
  it("confirming the import adds the accepted rows only", async () => {
    const d = (db = await openMemoryDb());
    const p = await seedPerson(d);
    const pv = previewImport("email\njo@acme.example\nsam@acme.example\nbad row");
    const r = await confirmImport(d, ownerCtx(p.ws), pv);
    expect(r).toMatchObject({ ok: true, data: { added: 2 } });
    expect(await count(d, "select 1 from suppression_global where reason = 'import'")).toBe(2);
  });

  // @spec: prompts/BP-13-optout-suppression-health.md "| SUPP.export |"
  it("export neutralises cells starting with = + - @ and writes an audit row", async () => {
    const d = (db = await openMemoryDb());
    const p = await seedPerson(d, { name: "=cmd|' /C calc'!A0", email: "x@evil.example" });
    const q = await seedPerson(d, { name: "@Bob", email: "bob@evil2.example" });
    await addEntry(d, ownerCtx(p.ws), { kind: "person", value: p.personId });
    await addEntry(d, ownerCtx(q.ws), { kind: "person", value: q.personId });
    const audit0 = await count(d, "select 1 from audit_log");
    const r = await exportCsv(d, ownerCtx(p.ws));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const cells = (r.data ?? "").split(/\r?\n/).flatMap((l: string) => l.split(","));
    for (const c of cells) expect(c.replace(/^"/, "")).not.toMatch(/^[=+\-@]/);
    expect(r.data).toContain("'=cmd");
    expect(await count(d, "select 1 from audit_log")).toBe(audit0 + 1);
  });
});
