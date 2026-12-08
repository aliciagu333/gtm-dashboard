// SEC-09 (BP-07): actions accept only the fields they need; the wrapper sets workspace, actor and
// approval fields. Extra role / workspace_id / approved fields are a typed validation error and
// leave the row unchanged. (BP-32 re-tests as a Member.)
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { addVoiceSample, listVoiceSamples } from "@/lib/voice/profile";
import { wsOf, ownerCtx } from "../support/drafting";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("SEC-09 strict action input", () => {
  it("an add-sample call carrying role/workspace_id/approved is refused and stores nothing", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const r = await addVoiceSample(db, ownerCtx(ws), { sender: "owner", text: "Hi there, a sample.", role: "owner", workspace_id: "x", approved: true } as never);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("invalid");
    expect(await listVoiceSamples(db, ws, "owner")).toHaveLength(0);
  });
});
