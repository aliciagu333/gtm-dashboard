// The database worker (issue 128, DB-107, DB-108). Every tab starts one of these; PGlite's worker
// protocol elects ONE of them (the leader, by a Web Lock) to open the IndexedDB-backed database,
// and every tab's queries go to that one instance, so all tabs see the same data and only one
// copy ever flushes to IndexedDB. Copied with PGlite's own files to /db/ by
// tooling/copy-db-worker.mjs and loaded as a same-origin module worker. It is plain ES modules
// with no importScripts, so the page's Trusted Types rule (SEC-11) and CSP worker-src 'self'
// stay as they are.
import "./quiet.js"; // first: it must wrap console.error before PGlite captures it
import { PGlite } from "./index.js";
import { worker } from "./worker/index.js";
import { flushOnlyAfterWrites } from "./flush.js";

// A plain static file server may send the .wasm without the wasm content type, which makes the
// streaming compile fail; read the bytes first (same patch as the page, src/lib/app/buffered-wasm.ts).
const WA = globalThis.WebAssembly;
if (WA && !WA.__gtmBuffered) {
  WA.__gtmBuffered = true;
  WA.instantiateStreaming = async (src, imports) => WA.instantiate(await (await src).arrayBuffer(), imports);
  WA.compileStreaming = async (src) => WA.compile(await (await src).arrayBuffer());
}

worker({
  async init(options) {
    return flushOnlyAfterWrites(await PGlite.create({ dataDir: options.dataDir }));
  },
});
