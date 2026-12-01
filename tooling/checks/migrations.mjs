// CC-24: migrations are append-only. A migration whose contents no longer match
// its recorded hash (edited after apply) or a recorded migration that vanished
// must be flagged. Brand-new migrations with no recorded hash are allowed.
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { result } from "./_util.mjs";

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

export function checkMigrationsAppendOnly({ dir, manifest, manifestPath }) {
  const recorded =
    manifest ??
    JSON.parse(readFileSync(manifestPath, "utf8"));
  const violations = [];
  const present = new Set(
    readdirSync(dir).filter((f) => f.endsWith(".sql")),
  );
  for (const [file, hash] of Object.entries(recorded)) {
    if (file === "comment") continue;
    if (!present.has(file)) {
      violations.push(`recorded migration "${file}" is missing (append-only)`);
      continue;
    }
    const actual = sha256(readFileSync(path.join(dir, file)));
    if (actual !== hash) {
      violations.push(`migration "${file}" was edited after apply (hash mismatch)`);
    }
  }
  return result(violations);
}
