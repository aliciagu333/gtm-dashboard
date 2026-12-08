// CT-W/meetings-read (D203): BP-16's real reader (src/lib/meetings/read.ts) passes the same
// conformance suite as the fake. The suite's workspace ids ("ws_1", "ws_2"), account ids and
// meeting ids are mapped to real rows in a fresh in-memory database; meeting ids come back as
// the suite's names through the external id.
import { createMeetingsReader } from "@/lib/meetings/read";
import { meetingsConformance } from "../../support/contracts/wave";
import { openMemoryDb } from "../../support/db";

meetingsConformance("real reader (BP-16)", async (rows) => {
  const db = await openMemoryDb();
  const wsIds = new Map<string, string>();
  const accIds = new Map<string, string>();
  const nameOf = new Map<string, string>();
  const wsFor = async (w: string) => {
    if (!wsIds.has(w)) wsIds.set(w, (await db.raw.query<{ id: string }>("insert into workspaces (name) values ($1) returning id", [w])).rows[0].id);
    return wsIds.get(w)!;
  };
  for (const r of rows) {
    const ws = await wsFor(r.ws);
    const accKey = `${r.ws}:${r.accountId}`;
    if (r.accountId && !accIds.has(accKey)) {
      accIds.set(accKey, (await db.raw.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, 'Acme') returning id", [ws, `${r.ws.replace(/_/g, "")}.example.com`])).rows[0].id);
    }
    const m = await db.raw.query<{ id: string }>(
      "insert into meetings (workspace_id, account_id, starts_at, attendee_tz, booking_source, external_id, status) values ($1, $2, $3::timestamptz, $4, $5, $6, $7) returning id",
      [ws, r.accountId ? accIds.get(accKey) : null, r.startsAt, r.zone, r.source === "founder" ? "manual" : "calendly", r.meetingId, r.status],
    );
    nameOf.set(m.rows[0].id, r.meetingId);
  }
  const real = createMeetingsReader(db);
  const back = <T extends { meetingId: string; accountId: string | null }>(m: T): T => ({
    ...m,
    meetingId: nameOf.get(m.meetingId) ?? m.meetingId,
    accountId: [...accIds.entries()].find(([, v]) => v === m.accountId)?.[0].split(":")[1] ?? m.accountId,
  });
  return {
    between: async (w, from, to) => (await real.between(await wsFor(w), from, to)).map(back),
    forAccount: async (w, a) => (await real.forAccount(await wsFor(w), accIds.get(`${w}:${a}`) ?? "00000000-0000-0000-0000-000000000000")).map(back),
  };
});
