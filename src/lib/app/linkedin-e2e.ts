// BP-14 e2e fixture (only when window.__GTM_E2E__ is set, never in production): an approved
// account per person with LinkedIn steps due now and an approved message, the way BP-07/BP-09
// leave them. Account status is state setup, written with triggers off for that one statement
// as the other e2e fixtures do (D169). Every write goes through the write path (writeOnce, BR-3):
// the data is seeded once per browser database (a fixed idempotency id); pause, notice and
// today's pastes are applied on a visit that asks for them.
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { writeOnce } from "@/lib/db/write";
import { NOTICE_VERSION } from "@/lib/linkedin/assist";
import { linkedinTablesReady } from "@/lib/linkedin/list";

export interface LinkedInSeed {
  statuses?: string[];
  people?: number;
  noProfileUrl?: boolean;
  pause?: "owner" | "kill";
  noticeAccepted?: boolean;
  pastesToday?: number;
}

const PEOPLE = [
  { name: "Dana Reyes", domain: "brightwell.example.com", slug: "dana-reyes" },
  { name: "Sam Ortiz", domain: "harbor.example.com", slug: "sam-ortiz" },
  { name: "Priya Nair", domain: "cobalt.example.com", slug: "priya-nair" },
];
const message = (first: string) => `Hi ${first}, I emailed about support onboarding last week and would like to connect.`;

async function seedSteps(tx: PgClient, ws: string, seed: LinkedInSeed, nowMs: number): Promise<void> {
  const statuses = seed.statuses ?? ["approved"];
  const nPeople = Math.max(1, Math.min(PEOPLE.length, seed.people ?? 1));
  for (let p = 0; p < nPeople; p++) {
    const who = PEOPLE[p];
    const mine = nPeople === 1 ? statuses : statuses.filter((_, i) => i % nPeople === p);
    const acc = (
      await tx.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) returning id", [ws, who.domain, who.domain.split(".")[0]])
    ).rows[0].id;
    await tx.query("set local session_replication_role = replica");
    await tx.query("update accounts set status = 'approved' where id = $1", [acc]);
    await tx.query("set local session_replication_role = origin");
    const url = seed.noProfileUrl ? null : `https://www.linkedin.com/in/${who.slug}/`;
    const person = (
      await tx.query<{ id: string }>(
        "insert into people (workspace_id, account_id, name, title, email, email_status, linkedin_url, linkedin_url_origin) values ($1, $2, $3, 'Head of Support', $4, 'valid', $5, $6) returning id",
        [ws, acc, who.name, `${who.slug.split("-")[0]}@${who.domain}`, url, url ? "founder_entered" : null],
      )
    ).rows[0].id;
    const seq = (await tx.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'active') returning id", [ws, acc])).rows[0].id;
    for (const [i, status] of mine.entries()) {
      const step = (
        await tx.query<{ id: string }>(
          "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, scheduled_for, idempotency_key) values ($1, $2, $3, $4, 0, 'linkedin_message', $5, to_timestamp($6 / 1000.0), $7) returning id",
          [ws, seq, person, i + 1, status, nowMs - 3_600_000, `e2e-li-${seq}-${i + 1}`],
        )
      ).rows[0].id;
      await tx.query("insert into message_bodies (workspace_id, step_id, subject, body, author) values ($1, $2, '', $3, 'agent')", [ws, step, message(who.name.split(" ")[0])]);
    }
  }
}

async function applyVisit(tx: PgClient, ws: string, seed: LinkedInSeed, nowMs: number): Promise<void> {
  const settings = await tx.query<{ id: string }>(
    "select us.id from user_settings us join memberships m on m.id = us.membership_id where m.workspace_id = $1 and m.role = 'owner' limit 1",
    [ws],
  );
  const sid = settings.rows[0]?.id;
  if (sid && seed.noticeAccepted) {
    await tx.query("update user_settings set li_notice_accepted_at = coalesce(li_notice_accepted_at, now()), li_notice_version = coalesce(li_notice_version, $2) where id = $1", [sid, NOTICE_VERSION]);
  }
  if (seed.pastesToday && seed.pastesToday > 0) {
    const have = await tx.query<{ n: number }>("select count(*)::int as n from linkedin_actions where workspace_id = $1 and action = 'pasted'", [ws]);
    const step = await tx.query<{ id: string; person_id: string }>("select id, person_id from sequence_steps where workspace_id = $1 order by created_at limit 1", [ws]);
    for (let k = Number(have.rows[0].n); k < seed.pastesToday && step.rows[0]; k++) {
      await tx.query(
        "insert into linkedin_actions (workspace_id, step_id, person_id, message_hash, action, method, extension_version, daily_count, consent_version, consent_at, created_at) values ($1, $2, $3, $4, 'pasted', 'extension', '1.0.0', $5, $6, now(), to_timestamp($7 / 1000.0))",
        [ws, step.rows[0].id, step.rows[0].person_id, "0".repeat(64), k + 1, NOTICE_VERSION, nowMs - 60_000],
      );
    }
  }
  const pauseCol = await tx.query("select 1 from information_schema.columns where table_name = 'workspaces' and column_name = 'paused_reason'");
  if (pauseCol.rows.length > 0) {
    if (seed.pause) await tx.query("update workspaces set paused_at = now(), paused_reason = $2 where id = $1", [ws, seed.pause]);
    else await tx.query("update workspaces set paused_at = null, paused_reason = null where id = $1 and paused_reason in ('owner','kill')", [ws]);
  }
}

export async function seedLinkedInForE2E(db: Db, ws: string, seed: LinkedInSeed, nowMs: number): Promise<void> {
  if (!(await linkedinTablesReady(db))) return;
  await writeOnce(db.raw, `e2e-linkedin-seed-${ws}`, (tx) => seedSteps(tx, ws, seed, nowMs));
  // A plain visit writes nothing.
  const visitChanges = Boolean(seed.noticeAccepted || (seed.pastesToday ?? 0) > 0 || seed.pause !== undefined);
  if (visitChanges) await writeOnce(db.raw, `e2e-linkedin-visit-${crypto.randomUUID()}`, (tx) => applyVisit(tx, ws, seed, nowMs));
}
