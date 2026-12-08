// EM-58 (home BP-07, re-test BP-19): the email BP-19 renders (the weekly email to the founder)
// has no tracking pixel, no image and no redirect link, so lessons never count opens.
import { afterEach, describe, expect, it } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { clearLearningProviders, learningWorkspace, sampleProposal } from "../support/learning";
import { proposeLesson } from "@/lib/learning/guardrails";
import { composeWeeklyEmail } from "@/lib/learning/weekly";

let db: Db | null = null;
afterEach(async () => {
  clearLearningProviders();
  await db?.close();
  db = null;
});

describe("EM-58 no open or link tracking in the weekly email", () => {
  it("given a rendered weekly email, then no 1x1 image, no image at all and no tracking redirect", async () => {
    db = await openMemoryDb();
    const { ws } = await learningWorkspace(db);
    await proposeLesson(db, ws, sampleProposal());
    const mail = await composeWeeklyEmail(db, ws, { founderEmail: "founder@lane.example", nowMs: Date.parse("2026-12-04T16:00:00.000Z"), tz: "UTC" });
    expect(mail.text).not.toMatch(/<img|width=["']?1["']?|height=["']?1["']?/i);
    expect(mail.text).not.toMatch(/https?:\/\//i);
    expect(mail.text).not.toMatch(/\b(click|track|redirect|utm_)\w*[=/]/i);
  });
});
