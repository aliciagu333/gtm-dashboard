/**
 * Send readiness for one step (GC-F2, GC-F3, F-S4-08, F-S4-09). BP-11 builds the checks; BP-12a's
 * canSend enforces them and the manual path refuses to copy a step that is not ready. Read only.
 *
 *   legal_identity         the footer identity is incomplete (links to the form)
 *   first_touch_prefix     a first touch whose subject starts with "Re:" / "Fwd:" / "FW:"
 *   region_unknown         region not known: asks the Owner "Where is {name}?"
 *   region_ca_no_proof     Canada without CASL proof
 *   region_uk_sole_trader  a UK sole trader (needs consent; none recorded in v1)
 *
 * Pixels are never used (pixel: false). EU, UK, Other and unknown get the notice.
 */
import type { PgClient } from "../db/client";
import { legalIdentityStatus, LEGAL_FIX_HREF } from "../legal/identity";
import { noticeFor, regionQuestion, type Region } from "./region";

export type ReadinessCode =
  | "legal_identity"
  | "first_touch_prefix"
  | "region_unknown"
  | "region_ca_no_proof"
  | "region_uk_sole_trader"
  | "step_missing";

export interface ReadinessBlock {
  code: ReadinessCode;
  message: string;
  fixHref?: string;
}

export interface Readiness {
  ok: boolean;
  blocks: ReadinessBlock[];
  notice: "eu" | "uk" | null;
  pixel: false;
}

type Reader = Pick<PgClient, "query">;

/** "Re:", "RE:", "Fwd:", "FW:" (and spaces before) at the start of a subject. */
export function hasReplyPrefix(subject: string): boolean {
  return /^\s*(re|fwd?)\s*:/i.test(subject);
}

export const READINESS_MESSAGES = {
  legal_identity: "Add your legal details (company name, postal address and privacy link) before anything can send.",
  first_touch_prefix: "A first email can't start with \"Re:\" or \"Fwd:\". Change the subject.",
  region_ca_no_proof: "Canada needs proof they published this address for business contact. Add the source first.",
  region_uk_sole_trader: "This person is a UK sole trader, so they need to agree to email first. This one can't send.",
  step_missing: "We couldn't find this email.",
} as const;

interface StepRow {
  step_no: number;
  sequence_id: string;
  account_id: string;
  person_id: string | null;
  subject: string | null;
  earlier: number;
  name: string | null;
  region: Region | null;
  uk_sole_trader: boolean | null;
  casl: string | null;
}

export async function sendReadiness(db: Reader, a: { ws: string; stepId: string }): Promise<Readiness> {
  const blocks: ReadinessBlock[] = [];
  const legal = await legalIdentityStatus(db, a.ws);
  if (!legal.complete) blocks.push({ code: "legal_identity", message: READINESS_MESSAGES.legal_identity, fixHref: LEGAL_FIX_HREF });

  const r = await db.query<StepRow>(
    `select st.step_no, st.sequence_id, s.account_id, st.person_id,
            (select mb.subject from message_bodies mb where mb.step_id = st.id order by mb.version desc, mb.created_at desc, mb.id desc limit 1) as subject,
            (select count(*)::int from sequence_steps e
               where e.sequence_id = st.sequence_id and e.channel = 'email' and e.step_no < st.step_no) as earlier,
            p.name, p.region, p.uk_sole_trader, p.casl_proof_claim_id::text as casl
       from sequence_steps st
       join sequences s on s.id = st.sequence_id
       left join people p on p.id = st.person_id
      where st.id = $1 and st.workspace_id = $2`,
    [a.stepId, a.ws],
  );
  const row = r.rows[0];
  if (!row) {
    blocks.push({ code: "step_missing", message: READINESS_MESSAGES.step_missing });
    return { ok: false, blocks, notice: null, pixel: false };
  }

  if (Number(row.earlier) === 0 && hasReplyPrefix(row.subject ?? "")) {
    blocks.push({ code: "first_touch_prefix", message: READINESS_MESSAGES.first_touch_prefix });
  }

  const region: Region = row.region ?? "unknown";
  const accountHref = `/accounts/view?id=${encodeURIComponent(row.account_id)}`;
  if (region === "unknown") {
    blocks.push({ code: "region_unknown", message: regionQuestion(row.name ?? "this person"), fixHref: accountHref });
  } else if (region === "ca" && !row.casl) {
    blocks.push({ code: "region_ca_no_proof", message: READINESS_MESSAGES.region_ca_no_proof, fixHref: accountHref });
  } else if (region === "uk" && row.uk_sole_trader === true) {
    blocks.push({ code: "region_uk_sole_trader", message: READINESS_MESSAGES.region_uk_sole_trader, fixHref: accountHref });
  }

  return { ok: blocks.length === 0, blocks, notice: noticeFor(region), pixel: false };
}
