import { describe, it, expect } from "vitest";
// @ts-expect-error plain JS module shipped to the browser as-is
import { flushOnlyAfterWrites } from "../../tooling/db-worker/flush.js";

// Issue 128 / D352: a committed change is on disk before its call returns. An implicit
// transaction commits at Sync, so the flush must come after Sync, not after Execute.
const msg = (type: string, len = 4) => {
  const b = new Uint8Array(1 + len);
  b[0] = type.charCodeAt(0);
  new DataView(b.buffer).setUint32(1, len);
  return b;
};

const enc = new TextEncoder();
/** A Parse ("P": unnamed statement, then the query text) or simple Query ("Q") message. */
const withSql = (type: "P" | "Q", sql: string) => {
  const body = enc.encode((type === "P" ? "\0" : "") + sql + "\0" + (type === "P" ? "\0\0" : ""));
  const b = new Uint8Array(5 + body.length);
  b[0] = type.charCodeAt(0);
  new DataView(b.buffer).setUint32(1, 4 + body.length);
  b.set(body, 5);
  return b;
};

function fake() {
  const log: string[] = [];
  const pg = {
    inTx: false,
    async execProtocol(_m?: unknown) { log.push("exec"); return {}; },
    async execProtocolRaw(_m?: unknown) { return new Uint8Array(); },
    async execProtocolStream(_m?: unknown) { return []; },
    async execProtocolRawStream(_m?: unknown) {},
    isInTransaction() { return this.inTx; },
    async syncToFs() { log.push("sync"); },
  };
  return { pg, log, w: flushOnlyAfterWrites(pg) as typeof pg };
}

describe("worker flush rule", () => {
  it("parse/describe/bind never flush; Execute alone waits; the Sync that commits flushes once", async () => {
    const { w, log } = fake();
    await w.execProtocol(msg("P"));
    await w.execProtocol(msg("B"));
    await w.execProtocol(msg("E"));
    expect(log.filter((x) => x === "sync")).toHaveLength(0);
    await w.execProtocol(msg("S"));
    expect(log.filter((x) => x === "sync")).toHaveLength(1);
    await w.execProtocol(msg("S")); // nothing written since: no extra flush
    expect(log.filter((x) => x === "sync")).toHaveLength(1);
  });

  it("the page's own end-of-query syncToFs flushes only when something is unflushed", async () => {
    const { w, log } = fake();
    await w.execProtocol(msg("P"));
    await w.execProtocol(msg("S"));
    await w.syncToFs(); // a read: nothing written
    expect(log).not.toContain("sync");
    await w.execProtocol(msg("E"));
    await w.syncToFs(); // written, Sync not yet seen: flushes now
    expect(log.filter((x) => x === "sync")).toHaveLength(1);
    await w.syncToFs(); // already flushed
    expect(log.filter((x) => x === "sync")).toHaveLength(1);
  });

  it("a flush that fails is tried again on the next call", async () => {
    const { w, pg, log } = fake();
    let fail = true;
    pg.syncToFs = async () => { if (fail) throw new Error("quota"); log.push("sync"); };
    await w.execProtocol(msg("E"));
    await expect(w.execProtocol(msg("S"))).rejects.toThrow("quota");
    fail = false;
    await w.syncToFs();
    expect(log).toContain("sync");
  });

  it("a simple Query flushes after it, but not inside an open transaction block", async () => {
    const { w, pg, log } = fake();
    pg.inTx = true;
    await w.execProtocol(msg("Q"));
    expect(log).not.toContain("sync");
    pg.inTx = false;
    await w.execProtocol(msg("Q")); // COMMIT
    expect(log.filter((x) => x === "sync")).toHaveLength(1);
  });

  it("a whole extended query in one call flushes once, after it", async () => {
    const { w, log } = fake();
    const one = new Uint8Array([...msg("B"), ...msg("E"), ...msg("S")]);
    await w.execProtocol(one);
    expect(log).toEqual(["exec", "sync"]);
  });

  it("a plain read never flushes (D210), whether parsed in the same call or an earlier one", async () => {
    const { w, log } = fake();
    await w.execProtocol(withSql("P", "select v from t where id = $1"));
    await w.execProtocol(msg("B"));
    await w.execProtocol(msg("E"));
    await w.execProtocol(msg("S"));
    await w.syncToFs();
    await w.execProtocol(withSql("Q", "  SHOW server_version"));
    await w.execProtocol(withSql("Q", "explain select 1"));
    expect(log).not.toContain("sync");
  });

  it("a write after a read flushes: the statement text decides, not the previous call", async () => {
    const { w, log } = fake();
    await w.execProtocol(withSql("Q", "select 1"));
    await w.execProtocol(withSql("P", "update t set v = $1"));
    await w.execProtocol(msg("E"));
    await w.execProtocol(msg("S"));
    expect(log.filter((x) => x === "sync")).toHaveLength(1);
    await w.execProtocol(withSql("Q", "with x as (select 1) insert into t select * from x"));
    expect(log.filter((x) => x === "sync")).toHaveLength(2);
  });
});
