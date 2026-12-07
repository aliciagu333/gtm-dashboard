// BP-05a tests-first (tests-ahead draft): the step-0 CSV import (acceptance 11, DB-96, SEC-32,
// UI-68): streamed, BOM and delimiter detected, formulas kept as text, every rejected row listed,
// nothing saved before Confirm.
//
// Module API these tests fix:
//   @/lib/import/csv      parseCsv(source: Blob | ReadableStream<Uint8Array>, limits?) ->
//                           { refused: true, reason } | { refused: false, encoding, delimiter, header,
//                             rows: Record<string, string>[], rejected: { line, reason }[], total }
//   @/lib/research/step0  previewStep0Import(db, ctx, { kind, file }) -> ActionResult<{ previewId, accepted, rejected }>
//                         confirmStep0Import(db, ctx, { previewId, idempotencyId }) -> ActionResult<{ saved }>
//                         cancelStep0Import(db, ctx, { previewId })
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, idem, withStage } from "../support/research-engine";
import { bigCsv, blob, euCsv } from "../support/csv-fixtures";
import { parseCsv } from "@/lib/import/csv";
import { previewStep0Import, confirmStep0Import, cancelStep0Import } from "@/lib/research/step0";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-05a step-0 CSV import (acceptance 11)", () => {
  it("BOM + semicolons + a formula cell + 50,000 rows: streamed, formula kept as text, every rejected row listed", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Given a CSV with a BOM, semicolons, a formula cell and 50,000 rows When imported Then it"
    const file = blob(bigCsv(50_000));
    // D363: browsers stream a file in 64 KB chunks; Node hands an in-memory Blob over as one
    // chunk, so the test feeds the same bytes in 64 KB pulls and counts what the parser pulls.
    const bytesIn = new Uint8Array(await file.arrayBuffer());
    let pulled = 0;
    let offset = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled++;
        if (offset >= bytesIn.length) return c.close();
        c.enqueue(bytesIn.subarray(offset, (offset += 65_536)));
      },
    });
    const r = await parseCsv(stream);
    expect(r.refused).toBe(false);
    if (r.refused) return;
    expect(pulled).toBeGreaterThan(1); // read as a stream of chunks, not one string
    expect(r.header).toEqual(["name", "domain"]); // BOM stripped from the first header
    expect(r.total).toBe(50_000);
    expect(r.rejected.map((x) => x.line)).toEqual([10_000, 20_000, 30_000, 40_000, 50_000].map((n) => n + 1));
    for (const x of r.rejected) expect(x.reason.trim().length).toBeGreaterThan(0);
    expect(r.rows.length + r.rejected.length).toBe(50_000);
    expect(r.rows[1].name).toBe("=1+1"); // the formula is text, never evaluated

    const eu = await parseCsv(blob(euCsv()));
    expect(eu.refused).toBe(false);
    if (eu.refused) return;
    expect(eu.delimiter).toBe(";");
    expect(eu.header).toEqual(["name", "domain", "note"]);
    expect(eu.rows[0].note).toBe("line one\r\nline two");
    expect(eu.rows[1].name).toBe('=HYPERLINK("http://x.example","click")');
    expect(eu.rows[2].note).toBe("00123");
  });

  it("preview saves nothing; Confirm saves the accepted rows once with an audit row; Cancel saves nothing", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Nothing saved until Confirm"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const cc0 = await db.changeCounter();
    const p = await previewStep0Import(db, ctx, { kind: "best", file: blob(euCsv()) });
    expect(p.ok).toBe(true);
    if (!p.ok || !p.data) return;
    expect(p.data.accepted).toBe(3);
    expect(await db.changeCounter()).toBe(cc0);
    expect(await count(db, "select 1 from step0_inputs")).toBe(0);

    const audit0 = await count(db, "select 1 from audit_log");
    const c = await confirmStep0Import(db, ctx, { previewId: p.data.previewId, idempotencyId: idem("imp") });
    expect(c.ok).toBe(true);
    const again = await confirmStep0Import(db, ctx, { previewId: p.data.previewId, idempotencyId: idem("imp") });
    expect(again.ok && again.data?.saved).toBeFalsy(); // a second Confirm of the same preview adds nothing (UI-91)
    expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);
    const stored = await db.query<{ p: string }>("select payload::text as p from step0_inputs where stage = 'seed'");
    expect(stored.rows.map((r) => r.p).join("")).toContain("=HYPERLINK(");
    expect(await count(db, "select 1 from jobs where kind in ('step0_pattern', 'research')")).toBeGreaterThan(0); // agent 16 starts

    const p2 = await previewStep0Import(db, ctx, { kind: "lost", file: blob(euCsv()) });
    const cc1 = await db.changeCounter();
    if (p2.ok && p2.data) await cancelStep0Import(db, ctx, { previewId: p2.data.previewId });
    expect(await db.changeCounter()).toBe(cc1);
  });
});
