// BP-25 part 2 (F-S2-05 Should, D586): the buying-group view for Series A+ sellers. It reads only
// what BP-06's contact finder stored (people.role_tag and the person's evidence cards, AI-43) –
// no second finder and no web call. Roles found each carry their source; the missing roles of the
// stage are named when fewer than 3 are found. LinkedIn is never a source (sources refuse it).
import type { PgClient } from "../db/client";
import { STAGE_ROLES } from "../agents/contact-finder";
import { readCurrentStage } from "../stage/config";

export const GROUP_MIN_ROLES = 3;

export const GROUP_ROLE_WORDS: Record<string, string> = {
  champion: "Champion",
  economic_buyer: "Economic buyer",
  user_lead: "User lead",
  technical_evaluator: "Technical evaluator",
  executive_sponsor: "Executive sponsor",
  problem_owner: "Problem owner",
  daily_user: "Daily user",
};
export const roleWords = (r: string): string => GROUP_ROLE_WORDS[r] ?? r.replace(/_/g, " ");

export interface GroupRole {
  role: string;
  name: string;
  title: string | null;
  sourceUrl: string;
}

export interface BuyingGroup {
  shown: boolean;
  roles: GroupRole[];
  missing: string[];
  text: string | null;
}

const LINKEDIN = /(^|\.)(linkedin\.com|lnkd\.in)$/i;
const hostOf = (u: string): string => {
  try {
    return new URL(u).hostname;
  } catch {
    return "";
  }
};

export async function readBuyingGroup(db: Pick<PgClient, "query">, ws: string, accountId: string): Promise<BuyingGroup> {
  const stage = await readCurrentStage(db, ws);
  if (stage !== "series_a_plus") return { shown: false, roles: [], missing: [], text: null };
  const r = await db.query<{ role_tag: string; name: string; title: string | null; url: string | null }>(
    `select p.role_tag, p.name, p.title,
            (select s.url from evidence_claims e join sources s on s.id = e.source_id
              where e.id = any(p.source_claim_ids) order by e.checked_at desc nulls last, e.id limit 1) as url
       from people p
      where p.account_id = $1 and p.workspace_id = $2 and p.role_tag is not null
      order by p.created_at, p.id`,
    [accountId, ws],
  );
  const seen = new Set<string>();
  const roles: GroupRole[] = [];
  for (const x of r.rows) {
    // A role counts only with a cited, non-LinkedIn source (AI-43, D101).
    if (!x.url || LINKEDIN.test(hostOf(x.url)) || seen.has(x.role_tag)) continue;
    seen.add(x.role_tag);
    roles.push({ role: x.role_tag, name: x.name, title: x.title, sourceUrl: x.url });
  }
  const missing = STAGE_ROLES.series_a_plus.filter((role) => !seen.has(role));
  const text = roles.length < GROUP_MIN_ROLES ? `Missing: ${missing.map((m) => roleWords(m).toLowerCase()).join(", ")}.` : null;
  return { shown: true, roles, missing, text };
}
