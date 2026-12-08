// PGlite's worker protocol forwards every wire-protocol message with a flush to IndexedDB after
// each one, and one query is several messages (parse, describe, bind, execute): about 7x slower
// than the same query on the page (measured: 115 ms against 16 ms). Parse, describe and bind
// change nothing on disk, so remember that an Execute or simple Query ran, and flush once the
// change is committed: after the Sync that ends an extended query (an implicit transaction
// commits at Sync, not at Execute) or after the simple Query itself, and only when no explicit
// transaction block is open. Every committed change is on disk before its call returns, as
// before (D352).
function scan(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const f = { write: false, end: false };
  for (let i = 0; i + 5 <= b.length; ) {
    const t = b[i];
    if (t === 0x45 /* E */ || t === 0x51 /* Q */) f.write = true;
    if (t === 0x53 /* S */ || t === 0x51 /* Q */) f.end = true;
    i += 1 + new DataView(b.buffer, b.byteOffset + i + 1, 4).getUint32(0);
  }
  return f;
}

export function flushOnlyAfterWrites(pg) {
  let dirty = false;
  const wrap = (name) => async (msg, opts) => {
    const f = scan(msg);
    if (f.write) dirty = true;
    const out = await pg[name](msg, { ...opts, syncToFs: false });
    if (dirty && f.end && !pg.isInTransaction()) {
      await pg.syncToFs();
      dirty = false; // only after the flush worked: a failed flush (full storage) is tried again
    }
    return out;
  };
  // The page's own end-of-query syncToFs call is a flush too: honour it only when something has
  // been written since the last flush, so reads and already-flushed writes cost nothing.
  const sync = async () => {
    if (dirty && !pg.isInTransaction()) {
      await pg.syncToFs();
      dirty = false;
    }
  };
  const wrapped = { syncToFs: sync, execProtocol: wrap("execProtocol"), execProtocolRaw: wrap("execProtocolRaw"), execProtocolStream: wrap("execProtocolStream"), execProtocolRawStream: wrap("execProtocolRawStream") };
  return new Proxy(pg, {
    get(target, prop) {
      if (Object.hasOwn(wrapped, prop)) return wrapped[prop];
      const v = Reflect.get(target, prop, target);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}
