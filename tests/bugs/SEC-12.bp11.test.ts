// SEC-12 re-test for BP-11 (home BP-01b): every setup-tracker and send-block "fix" link BP-11
// adds is an in-app path that safeNext keeps unchanged, so no fix link can lead off the site.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedOutreach, T0 } from "../support/outreach";
import { safeNext } from "../../src/lib/auth/redirect";
import { readSetupTracker } from "@/lib/setup/tracker";
import { sendReadiness } from "@/lib/compliance/readiness";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("SEC-12 BP-11 fix links stay on the site", () => {
  it("tracker and readiness fix links are same-origin paths", async () => {
    db = await openMemoryDb();
    const o = await seedOutreach(db, { approve: true, people: [{ region: "unknown" }] });
    const links = [
      ...(await readSetupTracker(db, { ws: o.ws, nowMs: T0 })).map((i) => i.fixHref),
      ...(await sendReadiness(db, { ws: o.ws, stepId: o.steps[0].id })).blocks.map((b) => b.fixHref).filter((h): h is string => !!h),
    ];
    expect(links.length).toBeGreaterThan(0);
    for (const href of links) expect({ href, safe: safeNext(href) }).toEqual({ href, safe: href });
  });
});
