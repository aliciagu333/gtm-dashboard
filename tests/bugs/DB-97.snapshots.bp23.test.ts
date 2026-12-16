// DB-97 (BP-23, D569), Tier 1: erasure also removes the person from stored public-page snapshots.
// A source snapshot is frozen after it is stored (WEB-32); erase_person may mask the person's name
// and email in place, same length, so other claims' quote offsets into the snapshot still hold.
// Nothing else about a source can change, and outside an erasure the snapshot stays frozen.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { DAY, T0, ERASE, FRESH, namedDrive, scanForPerson, seedPersonEverywhere } from "../support/data-rights";
import { logDsr, completeDsr } from "@/lib/rights/dsr";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function eraseSeeded(d: Db) {
  const p = await seedPersonEverywhere(d);
  const src = (await d.query<{ id: string; snapshot_text: string; content_hash: string; url: string }>("select id, snapshot_text, content_hash, url from sources where host = $1", [ERASE.domain])).rows[0];
  const other = "Priya Raman runs support";
  const start = src.snapshot_text.indexOf(other);
  await d.query(
    `insert into evidence_claims (workspace_id, subject, field, claim_text, quote, source_id, stated_or_inferred, excerpt_found, quote_start, quote_end, dom_region, checked_at)
     values ($1, $2, 'person_name', 'Priya Raman runs support', $3, $4, 'stated', true, $5, $6, 'main', now())`,
    [p.ws, ERASE.domain, other, src.id, start, start + other.length],
  );
  const ctx = { role: "owner" as const, ws: p.ws, actorId: null };
  const logged = await logDsr(d, ctx, { personId: p.personId, type: "delete", idempotencyId: "snap-log", nowMs: T0 });
  const requestId = (logged.ok && logged.data ? logged.data.id : "") as string;
  const drive = namedDrive();
  const backup = { takeAndVerify: async () => ({ verified: true, fileId: drive.put("backup-fresh.gtmb", "fresh") }) };
  const res = await completeDsr(d, ctx, { requestId, signIn: FRESH, drive: drive.transport, keep: memoryBackend(), backup, idempotencyId: "snap-run", nowMs: T0 + DAY });
  return { res, src, other };
}

describe("DB-97 (BP-23) erasure reaches stored page snapshots", () => {
  it("the person's name and email are masked in every snapshot; the rest of the page and other quotes are intact", async () => {
    // @spec: docs/spec/DATA_MODEL.md §8 "Per-person erasure (≤30 days) | erase_person() deletes the person"
    // @spec: docs/spec/BUG_PREVENTION.md DB-97 "Then a scan of all text columns, the run log and every backup finds 0 matches"
    db = await openMemoryDb();
    const { res, src, other } = await eraseSeeded(db);
    expect(res.ok).toBe(true);
    expect(await scanForPerson(db, [ERASE.name, ERASE.email])).toEqual([]);
    const after = (await db.query<{ snapshot_text: string; content_hash: string; url: string }>("select snapshot_text, content_hash, url from sources where id = $1", [src.id])).rows[0];
    expect(after.snapshot_text).toHaveLength(src.snapshot_text.length);
    expect(after.snapshot_text).toContain("leads customer success");
    expect(after.content_hash).toBe(src.content_hash);
    expect(after.url).toBe(src.url);
    const claim = (await db.query<{ quote_start: number; quote_end: number }>("select quote_start, quote_end from evidence_claims where quote = $1", [other])).rows[0];
    expect(after.snapshot_text.slice(claim.quote_start, claim.quote_end)).toBe(other);
  });

  it("outside an erasure a snapshot is still frozen (WEB-32), and even under the erase flag only a same-length mask of the text is allowed", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md WEB-32 "a source snapshot is never changed after it is stored"
    db = await openMemoryDb();
    await seedPersonEverywhere(db);
    const id = (await db.query<{ id: string }>("select id from sources where host = $1", [ERASE.domain])).rows[0].id;
    await expect(db.raw.query("update sources set snapshot_text = 'rewritten' where id = $1", [id])).rejects.toThrow(/never changed/);
    await expect(
      db.raw.transaction(async (tx) => {
        await tx.query("select set_config('gtm.erase_person', 'on', true)");
        await tx.query("update sources set snapshot_text = 'shorter' where id = $1", [id]);
      }),
    ).rejects.toThrow(/never changed/);
    await expect(
      db.raw.transaction(async (tx) => {
        await tx.query("select set_config('gtm.erase_person', 'on', true)");
        await tx.query("update sources set url = 'https://other.example.com/' where id = $1", [id]);
      }),
    ).rejects.toThrow(/never changed/);
  });
});
