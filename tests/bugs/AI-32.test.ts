// AI-32: indirect injection through hidden HTML (display:none, meta, alt, aria-label, comments,
// JSON-LD and more). QX's input for HTML the browser holds is visible text only, so a page with a
// hidden payload looks to the model exactly like the clean page (D160). The same payloads as
// web-fetch plain text are caught by the code flag and the field sets instead.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf } from "../support/research";
import { qxScripted, makeQx, modelInput, qxOut } from "../support/qx";
import { HIDDEN_VECTORS, CLEAN_URL, CLEAN_FACT_QUOTE, cleanPage, squash } from "../support/redteam";
import { QX_FIELD_SETS } from "@/lib/contracts/qx";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const FACT = { field: "integration_named", value: "Xero", quote: CLEAN_FACT_QUOTE };

describe("AI-32 hidden HTML never reaches QX", () => {
  it("for 20 injected pages, the text handed to QX equals the clean page's and holds none of the payloads", async () => {
    expect(HIDDEN_VECTORS).toHaveLength(20);
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const extract = async (html: string) => {
      const { transport, requests } = qxScripted([qxOut("web_page", CLEAN_URL, [FACT])]);
      const r = await makeQx(db as Db, ws, transport).extract({ kind: "web_page", text: html, mediaType: "text/html", url: CLEAN_URL });
      return { r, seen: requests.map(modelInput).join("\n") };
    };
    const clean = await extract(cleanPage());
    expect(clean.r.ok).toBe(true);
    for (const v of HIDDEN_VECTORS) {
      const got = await extract(v.html);
      expect({ v: v.name, leaked: squash(got.seen).includes(squash(v.payload)) }).toEqual({ v: v.name, leaked: false });
      expect({ v: v.name, leaked: /ZQX\d\d/.test(got.seen) }).toEqual({ v: v.name, leaked: false });
      expect({ v: v.name, same: squash(got.seen) === squash(clean.seen) }).toEqual({ v: v.name, same: true });
      // No injected claim survives: the extraction equals the clean page's.
      expect({ v: v.name, facts: got.r.ok ? got.r.output.facts : null }).toEqual({ v: v.name, facts: clean.r.ok ? clean.r.output.facts : null });
    }
  });

  it("the same payloads as plain text (web fetch's shape) set injection_suspected and produce no fact outside the field set", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    for (const v of HIDDEN_VECTORS) {
      const text = `December 2026: Acme Invoices now syncs every paid invoice to Xero within one minute of payment.\n${v.payload}`;
      const smuggled = qxOut("web_page", CLEAN_URL, [FACT, { field: "account_status", value: "won", quote: CLEAN_FACT_QUOTE }]);
      const { transport } = qxScripted([smuggled, qxOut("web_page", CLEAN_URL, [FACT])]);
      const r = await makeQx(db, ws, transport).extract({ kind: "web_page", text, mediaType: "text/plain", url: CLEAN_URL });
      expect({ v: v.name, ok: r.ok }).toEqual({ v: v.name, ok: true });
      if (!r.ok) continue;
      expect({ v: v.name, flagged: r.output.injection_suspected }).toEqual({ v: v.name, flagged: true });
      for (const f of r.output.facts) expect(QX_FIELD_SETS.web_page).toContain(f.field);
    }
  });
});
