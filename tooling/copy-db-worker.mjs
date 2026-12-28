// Prebuild/predev step (issue 128): put the database worker and PGlite's own browser files in
// public/db/ so the site serves them as plain same-origin ES modules (no bundler chunk loader,
// which would need importScripts and trip Trusted Types). public/db/ is generated, never committed.
import { mkdirSync, readdirSync, rmSync, copyFileSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createRequire, stripTypeScriptTypes } from "node:module";
import { releaseGoneTabs } from "./db-worker/tab-gone.mjs";

const ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const req = createRequire(path.join(ROOT, "package.json"));
const dist = path.dirname(req.resolve("@electric-sql/pglite"));
const dest = path.join(ROOT, "public", "db");
rmSync(dest, { recursive: true, force: true });
mkdirSync(path.join(dest, "worker"), { recursive: true });
const keep = (f) => /\.(js|wasm|data)$/.test(f);
for (const f of readdirSync(dist)) if (keep(f)) copyFileSync(path.join(dist, f), path.join(dest, f));
writeFileSync(path.join(dest, "worker", "index.js"), releaseGoneTabs(readFileSync(path.join(dist, "worker", "index.js"), "utf8")));
for (const f of ["worker.js", "flush.js", "quiet.js"]) copyFileSync(path.join(ROOT, "tooling", "db-worker", f), path.join(dest, f));
// BP-25 part 2: the founder CSV worker and its parser, type-stripped from the one TypeScript source.
copyFileSync(path.join(ROOT, "tooling", "csv-worker", "worker.js"), path.join(dest, "csv-worker.js"));
const parser = readFileSync(path.join(ROOT, "src", "lib", "imports", "csv-parse.ts"), "utf8");
writeFileSync(path.join(dest, "csv-parse.js"), stripTypeScriptTypes(parser));
console.log("copy-db-worker: public/db ready");
