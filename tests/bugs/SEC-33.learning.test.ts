// SEC-33 (re-test at BP-19): the Lessons tab search and filters are parameterized; an injection
// payload returns nothing extra and leaks no SQL.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf } from "../support/drafting";
import { seedLesson } from "../support/learning";
import { listLessons } from "@/lib/learning/lessons";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("SEC-33 learning filters are parameterized", () => {
  it("' or 1=1-- in search, metric and label returns no rows and no SQL text", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await seedLesson(db, ws, {});
    await seedLesson(db, ws, { statement: "Ops leads first", verdict: "lesson" });
    expect((await listLessons(db, { ws })).length).toBe(2);
    const payload = "' or 1=1--";
    for (const f of [{ search: payload }, { metric: payload }, { verdict: payload }]) {
      const r = await listLessons(db, { ws, ...f }).catch((e: Error) => e);
      if (r instanceof Error) expect(r.message).not.toMatch(/select|where|syntax/i);
      else expect(r).toEqual([]);
    }
  });
});
