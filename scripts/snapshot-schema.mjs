// Upgrade-fixture generator (BP-01a scope; DB-109). Saves a snapshot of the current
// released schema — the migration ledger (version, name, checksum) and the column shape of
// every table — into tests/fixtures/schemas/v<N>.json. When a later prompt adds migration
// N+1, this directory holds the v<N> snapshot; the upgrade check builds a database at each
// saved version, runs the newest migrations onto it, and compares, proving an upgrade never
// loses or corrupts data (ARCHITECTURE_V2_INTEGRITY §8).
//
// Run:  node --import tsx scripts/snapshot-schema.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { PgliteClient } from "../src/lib/db/client";
import { openDatabase } from "../src/lib/db/open";
import { MIGRATIONS, maxVersion } from "../src/lib/db/migrations";
import { listColumns } from "../src/lib/db/schema-check";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const OUT_DIR = path.join(ROOT, "tests", "fixtures", "schemas");

async function main() {
  const db = await openDatabase(new PgliteClient(await PGlite.create()));
  try {
    const version = maxVersion(MIGRATIONS);
    const ledger = await db.query(
      "select version, name, checksum from schema_version order by version",
    );
    const columns = await listColumns(db.raw);
    const snapshot = {
      version,
      generatedBy: "scripts/snapshot-schema.mjs",
      migrations: ledger.rows,
      columns,
    };
    mkdirSync(OUT_DIR, { recursive: true });
    const file = path.join(OUT_DIR, `v${String(version).padStart(4, "0")}.json`);
    writeFileSync(file, JSON.stringify(snapshot, null, 2) + "\n");
    console.log(`wrote ${path.relative(ROOT, file)} (${columns.length} columns, ${ledger.rows.length} migration(s))`);
  } finally {
    await db.close();
  }
}

await main();
