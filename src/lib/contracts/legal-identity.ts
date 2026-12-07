// Contract CT-W/legal-identity-read (D203; was CT-2): the founder's legal identity that every
// footer is rendered from (GC-F1, GC-F2). BP-07 creates `legal_identity` and renders the footer
// from it; BP-11 builds the form. Real reader: src/lib/compliance/legal-identity.ts (BP-07).
// Read by BP-11, BP-12a (canSend's legal_footer check), BP-12b (message builder), BP-13.

export interface LegalIdentity {
  senderName: string;
  companyName: string;
  postalAddress: string;
  privacyUrl: string;
  /** The founder's own address: opt-outs come back here (mailto unsubscribe, GC-D6). */
  replyToEmail: string;
}

/** The fields that must all be non-blank before anything can send (GC-F2). */
export const LEGAL_IDENTITY_REQUIRED: readonly (keyof LegalIdentity)[] = [
  "senderName",
  "companyName",
  "postalAddress",
  "privacyUrl",
  "replyToEmail",
];

export interface LegalIdentityReader {
  /** The saved identity, or null when none is saved yet. */
  current(ws: string): Promise<LegalIdentity | null>;
  /** Plain names of the missing required fields; empty means complete. */
  missing(ws: string): Promise<string[]>;
}
