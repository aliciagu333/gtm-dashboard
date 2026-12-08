// The database worker (issue 128, DB-107, DB-108). Every tab starts one of these; PGlite's worker
// protocol elects ONE of them (the leader, by a Web Lock) to open the IndexedDB-backed database,
// and every tab's queries go to that one instance, so all tabs see the same data and only one
// copy ever flushes to IndexedDB. Copied with PGlite's own files to /db/ by
// tooling/copy-db-worker.mjs and loaded as a same-origin module worker. It is plain ES modules
// with no importScripts, so the page's Trusted Types rule (SEC-11) and CSP worker-src 'self'
// stay as they are.
import { PGlite } from "./index.js";
import { worker } from "./worker/index.js";

// A plain static file server may send the .wasm without the wasm content type, which makes the
// streaming compile fail; read the bytes first (same patch as the page, src/lib/app/buffered-wasm.ts).
const WA = globalThis.WebAssembly;
if (WA && !WA.__gtmBuffered) {
  WA.__gtmBuffered = true;
  WA.instantiateStreaming = async (src, imports) => WA.instantiate(await (await src).arrayBuffer(), imports);
  WA.compileStreaming = async (src) => WA.compile(await (await src).arrayBuffer());
}

// PGlite's worker protocol forwards every wire-protocol message with a flush to IndexedDB after
// each one, and one query is several messages (parse, describe, bind, execute): about 7x slower
// than the same query on the page (measured: 115 ms against 16 ms). Parse, describe and bind
// change nothing on disk, so flush only after a message that can write (Execute or a simple
// Query) once no transaction is open: every committed change is on disk before its call
// returns, exactly as before (D352).
function canWrite(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i + 5 <= b.length; ) {
    if (b[i] === 0x45 /* E */ || b[i] === 0x51 /* Q */) return true;
    i += 1 + new DataView(b.buffer, b.byteOffset + i + 1, 4).getUint32(0);
  }
  return false;
}

function flushOnlyAfterWrites(pg) {
  const wrap = (name) => async (msg, opts) => {
    const out = await pg[name](msg, { ...opts, syncToFs: false });
    if (canWrite(msg) && !pg.isInTransaction()) await pg.syncToFs();
    return out;
  };
  const wrapped = { execProtocol: wrap("execProtocol"), execProtocolRaw: wrap("execProtocolRaw"), execProtocolStream: wrap("execProtocolStream"), execProtocolRawStream: wrap("execProtocolRawStream") };
  return new Proxy(pg, {
    get(target, prop) {
      if (Object.hasOwn(wrapped, prop)) return wrapped[prop];
      const v = Reflect.get(target, prop, target);
      return typeof v === "function" ? v.bind(target) : v;
    },
  });
}

worker({
  async init(options) {
    return flushOnlyAfterWrites(await PGlite.create({ dataDir: options.dataDir }));
  },
});
