// BP-10 live benchmark body (D430, D432), started by tooling/first-value-live.mjs with the
// founder's own key in ANTHROPIC_API_KEY. Each company runs first value on the real web through
// the same research client, QX and cost reservation the app uses, in a throwaway in-memory
// database. Prints per-company results and the p90; exits non-zero when p90 is 5 minutes or more.
import { loadCompanies, p90, FIVE_MINUTES_MS } from "./harness";

async function main() {
  const { openMemoryDb } = await import("../support/db");
  const { runFirstValue } = await import("../../src/lib/first-value/run");
  const { anthropicTransport } = await import("../../src/lib/ai/transport");
  const { createResearchClient, ledgerCostDeps } = await import("../../src/lib/research/client");
  const { createSourceReader } = await import("../../src/lib/research/store");
  const apiKey = process.env.ANTHROPIC_API_KEY ?? "";
  const transport = anthropicTransport(() => apiKey);
  const { nowMs } = await import("../../src/lib/clock");
  const sleep = (ms: number) => new Promise<void>((res) => setTimeout(res, ms));
  const times: number[] = [];
  let short = 0;
  for (const c of loadCompanies()) {
    const db = await openMemoryDb();
    try {
      const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
      const cost = ledgerCostDeps(db, ws, { nowMs, zone: "UTC" });
      const start = nowMs();
      const out = await runFirstValue(db, { role: "owner", ws, actorId: null }, {
        siteUrl: c.url,
        stage: c.benchmarkStage,
        nowMs,
        sleep,
        research: createResearchClient({ db, ws, transport, nowMs, sleep, ...cost }),
        sources: createSourceReader(db, ws),
        model: transport,
        idempotencyId: `live:${c.slug}:${start}`,
      });
      const ms = nowMs() - start;
      if (out.accounts.length >= 3) times.push(ms);
      else short++;
      console.log(`${c.slug}: ${out.accounts.length} accounts in ${Math.round(ms / 1000)} s${out.message ? ` (${out.message})` : ""}`);
    } catch (e) {
      short++;
      console.log(`${c.slug}: stopped (${e instanceof Error ? e.message : String(e)})`);
    } finally {
      await db.close();
    }
  }
  const p = times.length ? p90(times) : Infinity;
  console.log(`p90 ${Number.isFinite(p) ? Math.round(p / 1000) : "-"} s over ${times.length} companies with 3 accounts; ${short} with fewer`);
  process.exit(p < FIVE_MINUTES_MS ? 0 : 1);
}

void main();
