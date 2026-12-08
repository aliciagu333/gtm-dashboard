// CT-W/legal-identity-read (D203): BP-07's real reader (src/lib/compliance/legal-identity.ts)
// passes the same conformance suite as the fake. The suite's workspace is the seeded one; its
// identity row is written raw (BP-11 builds the form that saves it).
import { createLegalIdentityReader } from "@/lib/compliance/legal-identity";
import type { LegalIdentityReader } from "@/lib/contracts/legal-identity";
import { legalIdentityConformance } from "../../support/contracts/wave";
import { openMemoryDb } from "../../support/db";
import { seedWorkspace } from "../../support/accounts";

legalIdentityConformance("real legal_identity (BP-07)", async (byWs) => {
  const db = await openMemoryDb();
  const home = await seedWorkspace(db, "seed");
  const real = createLegalIdentityReader(db);
  const map = new Map<string, string>();
  for (const [ws, p] of Object.entries(byWs)) {
    map.set(ws, home.ws);
    await db.raw.query(
      `insert into legal_identity (workspace_id, sender_name, legal_entity, postal_address, privacy_url, reply_to_email)
       values ($1, $2, $3, $4, $5, $6)`,
      [home.ws, p.senderName ?? "", p.companyName ?? "", p.postalAddress ?? "", p.privacyUrl ?? "", p.replyToEmail ?? ""],
    );
  }
  const reader: LegalIdentityReader = {
    current: async (ws) => real.current(map.get(ws) ?? home.ws),
    missing: async (ws) => real.missing(map.get(ws) ?? home.ws),
  };
  return reader;
});
