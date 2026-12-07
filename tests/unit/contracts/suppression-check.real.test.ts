// CT-1/suppression-check (D184): BP-05a's real is_suppressed() (src/lib/suppression/check.ts)
// passes the same conformance suite as the fake. suppress() is BP-11's, so the seed rows are
// written raw with BP-05a's own hash functions (the per-founder pepper, D169). An email row
// also carries its domain_hash (DATA_MODEL §3d) but suppresses only that address.
import { createSuppressionChecker } from "@/lib/suppression/check";
import { emailHash, domainHash } from "@/lib/suppression/hash";
import { suppressionCheckConformance } from "../../support/contracts/suppression";
import { openMemoryDb } from "../../support/db";

suppressionCheckConformance("real is_suppressed (BP-05a)", async (seed) => {
  const db = await openMemoryDb();
  for (const { target, reason } of seed) {
    const e = target.email ? await emailHash(db, target.email) : null;
    const d = await domainHash(db, target.domain ?? target.email!.split("@")[1]);
    await db.raw.query("insert into suppression_global (email_hash, domain_hash, reason, first_seen_at) values ($1, $2, $3, now())", [e, d, reason]);
  }
  return createSuppressionChecker(db);
});
