// The founder CSV worker (BP-25 part 2, F-S2-14): parses an imported CSV off the main thread.
// Copied to /db/ by tooling/copy-db-worker.mjs next to csv-parse.js, which that script makes by
// stripping the types from src/lib/imports/csv-parse.ts (one parser, no copy to keep in step).
// Plain ES module, no importScripts: CSP worker-src 'self' and Trusted Types are unchanged.
import { parseFounderCsv } from "./csv-parse.js";

self.onmessage = (e) => {
  try {
    self.postMessage({ ok: true, parsed: parseFounderCsv(String(e.data?.text ?? "")) });
  } catch {
    self.postMessage({ ok: false });
  }
};
