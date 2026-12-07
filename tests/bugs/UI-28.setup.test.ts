// UI-28 (re-tested at BP-04a; home BP-01b): a link or a page load never causes a side effect.
// Opening /setup or Settings -> Your data only reads; the data-use notice is acknowledged by a
// button that runs code on click, and its "Your data" link goes to a read-only page.
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf } from "../support/setup";
import { findSideEffectLinks } from "../../src/lib/ui/safe-links";
import { NoticeStep } from "../../src/components/setup/NoticeStep";
import { readSetupState } from "../../src/lib/setup/actions";
import { createSetupRegistry, registerSetupSteps } from "../../src/lib/setup/registry";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const SETUP_DIR = path.join(process.cwd(), "src", "components", "setup");

describe("UI-28 setup links and loads have no side effects", () => {
  it("the notice acknowledges with a button, and its only link is the read-only Your data page", () => {
    const html = renderToStaticMarkup(createElement(NoticeStep, { acknowledged: false, busy: false, onAck: () => {} }));
    const links = [...html.matchAll(/<a\b[^>]*href="([^"]*)"/g)].map((m) => m[1]);
    expect(links).toEqual(["/data?from=setup#your-data"]);
    expect(html).toMatch(/<button\b[^>]*data-contract="SETUP\.notice\.ack"/);
    expect(findSideEffectLinks(html)).toEqual([]);
  });

  it("no setup component has a side-effecting link", () => {
    const files = readdirSync(SETUP_DIR).filter((f) => f.endsWith(".tsx"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(findSideEffectLinks(readFileSync(path.join(SETUP_DIR, f), "utf8")), f).toEqual([]);
  });

  it("loading the setup state and working out the resume step, as a page load or prefetch would, writes nothing", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const reg = createSetupRegistry();
    registerSetupSteps(reg, db);
    const before = await db.changeCounter();
    await readSetupState(db, ws);
    await reg.resumeAt({ ws });
    expect(await db.changeCounter()).toBe(before);
    const ack = await db.query<{ at: string | null }>("select data_notice_ack_at::text as at from memberships");
    expect(ack.rows.every((r) => r.at === null)).toBe(true);
  });
});
