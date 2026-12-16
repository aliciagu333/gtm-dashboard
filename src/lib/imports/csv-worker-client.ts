// BP-25 part 2 (F-S2-14, D586): parse a founder CSV in a Web Worker so a 50,000-row file never
// blocks the page. The worker (/db/csv-worker.js, built from ./csv-parse by
// tooling/copy-db-worker.mjs) is a same-origin module worker, as the database worker is, so CSP
// worker-src 'self' and the Trusted Types policy stay as they are. Where no worker can start (an
// old browser, a test runner) or it fails, the same parser runs on the page instead. Client-only.
import { isParsedFounderCsv, parseFounderCsv, type ParsedFounderCsv } from "./csv-parse";

export const CSV_WORKER_URL = "/db/csv-worker.js";

export function parseCsvOffMainThread(text: string): Promise<ParsedFounderCsv> {
  if (typeof Worker === "undefined") return Promise.resolve(parseFounderCsv(text));
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(CSV_WORKER_URL, { type: "module" });
    } catch {
      resolve(parseFounderCsv(text));
      return;
    }
    const done = (p: ParsedFounderCsv) => {
      worker.terminate();
      resolve(p);
    };
    worker.onmessage = (e: MessageEvent<{ ok?: boolean; parsed?: unknown }>) =>
      done(e.data?.ok && isParsedFounderCsv(e.data.parsed) ? e.data.parsed : parseFounderCsv(text));
    worker.onerror = () => done(parseFounderCsv(text));
    worker.postMessage({ text });
  });
}
