// AI-40 re-test in BP-03c: QX uses BP-03b's quote checker, so a quote found only in hidden HTML,
// or too short to mean anything, never comes out of QX as a fact.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf } from "../support/research";
import { qxScripted, makeQx, qxOut } from "../support/qx";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const URL = "https://acme.example/careers";
const HTML =
  '<html><body><div style="display:none">Acme will open a new engineering office in Berlin next spring</div>' +
  "<main><p>Acme builds payment tools for small businesses across Europe and North America.</p></main></body></html>";

describe("AI-40 (re-test) QX takes no hidden or trivial quote", () => {
  it("a quote that occurs only in a display:none div is rejected, so QX returns couldn't read", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const bad = qxOut("web_page", URL, [{ field: "change_title", value: "Berlin office", quote: "Acme will open a new engineering office in Berlin next spring" }]);
    const r = await makeQx(db, ws, qxScripted([bad, bad]).transport).extract({ kind: "web_page", text: HTML, mediaType: "text/html", url: URL });
    expect(r).toEqual({ ok: false, reason: "couldnt_read" });
  });

  it("a 3-word quote is rejected even though it is on the page", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const bad = qxOut("web_page", URL, [{ field: "product_category", value: "payment tools", quote: "builds payment tools" }]);
    const r = await makeQx(db, ws, qxScripted([bad, bad]).transport).extract({ kind: "web_page", text: HTML, mediaType: "text/html", url: URL });
    expect(r).toEqual({ ok: false, reason: "couldnt_read" });
  });

  it("the visible quote of 8+ words is accepted", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const good = qxOut("web_page", URL, [{ field: "product_category", value: "payment tools", quote: "Acme builds payment tools for small businesses across Europe" }]);
    const r = await makeQx(db, ws, qxScripted([good]).transport).extract({ kind: "web_page", text: HTML, mediaType: "text/html", url: URL });
    expect(r.ok).toBe(true);
  });
});
