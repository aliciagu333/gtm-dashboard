/**
 * Approval e2e fixtures (client-only, BP-09). Runs only when Playwright set window.__GTM_E2E__
 * (never in normal use). Accounts and people are fixture rows written with the account guard off
 * (as tests/support does, D392); every approval is made through approveSequence() with an Owner
 * click, never written directly.
 *  - seedDeck { unusual }: on top of BP-08's deck seed, the first N deck accounts get a CEO first touch
 *  - seedBulk { eligible, complianceUnknown, regulated }: accounts that pass the Approve-all bar
 *  - seedApproved { accounts, stageSwitchTo }: approved accounts, then a stage switch question each
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { runAction } from "@/lib/db/action";
import type { E2EConfig } from "./fakes-bridge";
import { renderFooter } from "@/lib/compliance/footer";
import { E2E_LEGAL } from "./drafts-e2e";
import { approveSequence } from "@/lib/approval/approve";
import { askKeepOrRedraft, type CompanyStage } from "@/lib/approval/stage-switch";

const DAY = 86_400_000;
const SENDER = { name: "Lane Founder", company: E2E_LEGAL.legal_entity, unsubscribeUrl: "https://gtm-dashboard.pages.dev/u/TOKEN" };
const PEOPLE = ["Dana Reyes", "Jane Lee", "Priya Shah", "Omar Diaz", "Mei Chen", "Luca Rossi", "Ana Silva", "Sam Okafor"];

async function legal(q: PgClient, ws: string): Promise<void> {
  await q.query(
    `insert into legal_identity (workspace_id, legal_entity, postal_address, privacy_url, retention_months)
     values ($1, $2, $3, $4, $5) on conflict (workspace_id) do nothing`,
    [ws, E2E_LEGAL.legal_entity, E2E_LEGAL.postal_address, E2E_LEGAL.privacy_url, E2E_LEGAL.retention_months],
  );
}

async function seedSequence(q: PgClient, ws: string, i: number, o: { title?: string; prefix: string }): Promise<{ accountId: string; sequenceId: string }> {
  const domain = `${o.prefix}${i + 1}.example.com`;
  const name = `${o.prefix.replace(/^./, (c) => c.toUpperCase())} ${i + 1}`;
  const acc = (await q.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) returning id", [ws, domain, name])).rows[0].id;
  // Fixture state, triggers off for this one write (as BP-08's deck seed does, D169).
  await q.query("set local session_replication_role = replica");
  await q.query("update accounts set status = 'awaiting_owner' where id = $1", [acc]);
  await q.query("set local session_replication_role = origin");
  const personName = PEOPLE[i % PEOPLE.length];
  const person = (
    await q.query<{ id: string }>(
      "insert into people (workspace_id, account_id, name, title, email, email_status, region) values ($1, $2, $3, $4, $5, 'valid', 'us') returning id",
      [ws, acc, personName, o.title ?? "Head of Support", `${personName.split(" ")[0].toLowerCase()}@${domain}`],
    )
  ).rows[0].id;
  const seq = (await q.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'draft') returning id", [ws, acc])).rows[0].id;
  const footer = renderFooter(E2E_LEGAL, SENDER);
  const steps = [
    { no: 1, day: 0, channel: "email", subject: "support onboarding", text: `Hi ${personName.split(" ")[0]},\n\nSaw your support team is growing. Worth a short chat about onboarding?\n\nLane` },
    { no: 2, day: 4, channel: "email", subject: "Re: support onboarding", text: `Hi ${personName.split(" ")[0]},\n\nOne more thought on onboarding.\n\nLane` },
    { no: 3, day: 6, channel: "linkedin_manual", subject: "", text: `Hi ${personName.split(" ")[0]}, saw the onboarding post. Worth a short chat?` },
  ];
  for (const s of steps) {
    const id = (
      await q.query<{ id: string }>(
        "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, $3, $4, $5, $6, 'draft', $7) returning id",
        [ws, seq, person, s.no, s.day, s.channel, `e2e-${seq}-${s.no}`],
      )
    ).rows[0].id;
    await q.query("insert into message_bodies (workspace_id, step_id, subject, body, author) values ($1, $2, $3, $4, 'agent')", [
      ws,
      id,
      s.subject,
      s.channel === "email" ? `${s.text}\n\n${footer}` : s.text,
    ]);
    await q.query("update sequence_steps set status = 'ready' where id = $1", [id]);
  }
  await q.query("update sequences set status = 'ready' where id = $1", [seq]);
  return { accountId: acc, sequenceId: seq };
}

async function seedFit(q: PgClient, ws: string, accountId: string, nowMs: number, o: { compliance: "met" | "unknown" }): Promise<void> {
  let rubric = (await q.query<{ id: string }>("select id from icp_rubrics where workspace_id = $1 order by created_at desc limit 1", [ws])).rows[0]?.id;
  if (!rubric) {
    rubric = (await q.query<{ id: string }>("insert into icp_rubrics (workspace_id, stage) values ($1, 'seed') returning id", [ws])).rows[0].id;
    const labels = ["Support team", "Ticket volume", "Hiring support", "Compliance", "Help center", "Funding", "Region", "Tooling", "Growth", "Warm path"];
    for (let p = 1; p <= 10; p++) {
      await q.query("insert into icp_criteria (workspace_id, rubric_id, position, label, required, freshness_days) values ($1, $2, $3, $4, $5, 180)", [ws, rubric, p, labels[p - 1], p <= 2]);
    }
  }
  const crit = (await q.query<{ id: string; label: string }>("select id, label from icp_criteria where rubric_id = $1 order by position", [rubric])).rows;
  const domain = (await q.query<{ domain_norm: string }>("select domain_norm from accounts where id = $1", [accountId])).rows[0].domain_norm;
  const src = (
    await q.query<{ id: string }>(
      `insert into sources (workspace_id, url, publisher, kind, host, provenance, outcome, snapshot_text, content_hash, signal, published_at, fetched_at)
       values ($1, $2, 'Example News', 'news', 'news.example.com', 'search', 'ok', $3, $4, 'news', to_timestamp($5 / 1000.0), to_timestamp($6 / 1000.0)) returning id`,
      [ws, `https://news.example.com/${domain}`, `${domain} doubles its support team this quarter`, `e2e-${domain}`, nowMs - 10 * DAY, nowMs],
    )
  ).rows[0].id;
  const claim = (
    await q.query<{ id: string }>(
      `insert into evidence_claims (workspace_id, subject, field, claim_text, quote, source_id, stated_or_inferred, excerpt_found, quote_start, quote_end, checked_at)
       values ($1, $2, 'news_event', 'Doubling the support team', 'doubles its support team', $3, 'stated', true, 0, 24, now()) returning id`,
      [ws, domain, src],
    )
  ).rows[0].id;
  let left = 8;
  for (const c of crit) {
    const state = c.label === "Compliance" && o.compliance === "unknown" ? "unknown" : left-- > 0 ? "met" : "unknown";
    await q.query(
      `insert into criterion_checks (workspace_id, account_id, criterion_id, state, claim_id, source_date, checked_at, expires_at)
       values ($1, $2, $3, $4, $5, to_timestamp($6 / 1000.0), to_timestamp($7 / 1000.0), to_timestamp($8 / 1000.0))`,
      [ws, accountId, c.id, state, state === "unknown" ? null : claim, nowMs - 10 * DAY, nowMs, nowMs + 150 * DAY],
    );
  }
  // BP-25 (D583): with What argues against answered ("None found" with a note).
  await q.query(
    "insert into account_hypotheses (workspace_id, account_id, sentence, why_them_claim, why_now_claim, against_none_found, against_none_note) values ($1, $2, 'Support load is growing fast', $3, $3, true, 'Checked reviews and forums: nothing argues against.')",
    [ws, accountId, claim],
  );
}

export async function seedApprovalForE2E(db: Db, ws: string, cfg: E2EConfig, nowMs: number): Promise<void> {
  // seedDeck's accounts come from BP-08's deck seed (deck-e2e.ts, run first); BP-09 only makes the
  // first `unusual` of them a CEO first touch (an unusual item, F-S3-15). Idempotent on reload.
  const unusual = cfg.seedDeck?.unusual ?? 0;
  if (unusual > 0) {
    await runAction(db, { role: "owner", ws, actorId: null }, {
      name: "e2e.seed.unusual",
      idempotencyId: `e2e-unusual:${ws}:${unusual}`,
      run: async (q) => {
        await q.query(
          `update people set title = 'CEO' where workspace_id = $1 and account_id in
             (select id from accounts where workspace_id = $1 and domain_norm like 'deck%' order by domain_norm limit $2)`,
          [ws, unusual],
        );
        return null;
      },
    });
  }
  if (!cfg.seedBulk && !cfg.seedApproved) return;
  // A reload must not seed twice.
  if ((await db.query("select 1 from sequences where workspace_id = $1 limit 1", [ws])).rows.length > 0) return;
  const made: { accountId: string; sequenceId: string }[] = [];
  await runAction(db, { role: "owner", ws, actorId: null }, {
    name: "e2e.seed.approval",
    idempotencyId: `e2e-approval:${ws}`,
    run: async (q) => {
      await legal(q, ws);
      if (cfg.seedBulk) {
        if (cfg.seedBulk.regulated) await q.query("update workspaces set regulated = true where id = $1", [ws]);
        const eligible = cfg.seedBulk.eligible ?? 0;
        const unknown = cfg.seedBulk.complianceUnknown ?? 0;
        for (let i = 0; i < eligible + unknown; i++) {
          const s = await seedSequence(q, ws, i, { prefix: "bulk" });
          await seedFit(q, ws, s.accountId, nowMs, { compliance: i >= eligible ? "unknown" : "met" });
        }
      }
      for (let i = 0; i < (cfg.seedApproved?.accounts ?? 0); i++) {
        const s = await seedSequence(q, ws, i, { prefix: "live" });
        // BP-25 (D583): the card answers What argues against, or approval is refused (the bulk
        // accounts get theirs from seedFit's card).
        await q.query(
          "insert into account_hypotheses (workspace_id, account_id, sentence, against_none_found, against_none_note) values ($1, $2, 'Support load is growing fast', true, 'Checked reviews and forums: nothing argues against.')",
          [ws, s.accountId],
        );
        made.push(s);
      }
      return null;
    },
  });
  if (cfg.seedApproved) {
    const ctx = { role: "owner" as const, ws, actorId: null, actorKind: "user" as const, gesture: "click" as const, session: { signedIn: true, email: cfg.email ?? "founder@example.com" } };
    for (const s of made) await approveSequence(db, ctx, { sequenceId: s.sequenceId, version: 1, nowMs });
    if (cfg.seedApproved.stageSwitchTo) await askKeepOrRedraft(db, { ws, stage: cfg.seedApproved.stageSwitchTo as CompanyStage, nowMs });
  }
}
