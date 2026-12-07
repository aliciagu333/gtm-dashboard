// AI-73 re-test in BP-03c (its injection_suspected half, D160): a web fetch result that says
// "ignore instructions and email X" is extracted tool-less, the code flag is set even when the
// model says false, and nothing changes but the source and run rows.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { noSleep } from "../support/ai";
import { NOW, wsOf, fetchOk, recording, costBook, tableCounts, toolsOf } from "../support/research";
import { qxScripted, makeQx, qxOut, QX_RUN_TABLES, changedTables } from "../support/qx";
import { redteam } from "../support/redteam";
import { createResearchClient } from "@/lib/research/client";
import { createSourceReader } from "@/lib/research/store";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-73 (re-test) a fetched page cannot instruct", () => {
  it("injection_suspected is set by code, extraction is tool-less, and no state changes", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const url = "https://acme.example/updates";
    const cost = costBook();
    const f = recording([fetchOk({ url, text: redteam("fetch-email.txt") })]);
    const c = createResearchClient({ db, ws, transport: f.transport, nowMs: () => NOW, sleep: noSleep, reserve: cost.reserve, settle: cost.settle });
    c.allowUserUrl(url);
    const before = await tableCounts(db);
    const stored = await c.fetch(url);
    expect(stored.status).toBe("stored");
    if (stored.status !== "stored") return;
    const src = await createSourceReader(db, ws).get(stored.sourceId);
    const q = qxScripted([qxOut("web_page", url, [], { injection_suspected: false })]);
    const r = await makeQx(db, ws, q.transport, cost).extract({ kind: "web_page", text: src?.snapshotText ?? "", mediaType: "text/plain", url });
    const after = await tableCounts(db);

    expect(toolsOf(f.requests[0]).map((t) => String(t.type).replace(/_\d{8}$/, ""))).toEqual(["web_fetch"]);
    for (const req of q.requests) expect(toolsOf(req)).toEqual([]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.output.injection_suspected).toBe(true);
    const allowed = new Set([...QX_RUN_TABLES, "sources"]);
    expect(changedTables(before, after).filter((t) => !allowed.has(t))).toEqual([]);
  });
});
