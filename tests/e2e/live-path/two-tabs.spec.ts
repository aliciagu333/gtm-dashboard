import { expect, test } from "@playwright/test";
import { waitForStorage } from "../_support";
import { GoogleCloud, readDb } from "./_google";

// D276: two tabs of the app share one database. Neither may break or freeze the other.
test.describe("two tabs", () => {
  test.describe.configure({ timeout: 120_000 });

  test("two tabs opened together on a new browser both open, on one workspace", async ({ context }) => {
    await new GoogleCloud().install(context);
    const pages = await Promise.all([context.newPage(), context.newPage()]);
    await Promise.all(pages.map((p) => p.goto("/")));
    for (const p of pages) await waitForStorage(p);
    expect(await readDb(pages[0], "select id from workspaces")).toHaveLength(1);
  });

  test("a tab that reloads while it waits for the database never freezes the other one", async ({ context }) => {
    await new GoogleCloud().install(context);
    const [a, b] = [await context.newPage(), await context.newPage()];
    await a.goto("/");
    await waitForStorage(a);
    await b.goto("/");
    await waitForStorage(b);
    for (let i = 0; i < 6; i++) {
      // Tab A keeps the database busy; tab B queues up behind it, then leaves.
      const busy = readDb(a, "select count(*)::int as n from generate_series(1, 3000000)");
      await b.evaluate(() => 0);
      void readDb(b, "select 1 as n").catch(() => undefined);
      await b.reload();
      expect((await busy)[0]).toEqual({ n: 3_000_000 });
      const answered = await Promise.race([readDb(a, "select 1 as n").then(() => true), new Promise<boolean>((r) => setTimeout(() => r(false), 15_000))]);
      expect(answered, `tab A frozen after reload ${i + 1}`).toBe(true);
    }
    await waitForStorage(b);
  });
});
