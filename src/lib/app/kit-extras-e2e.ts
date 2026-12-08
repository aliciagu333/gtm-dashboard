/**
 * E2E-only fixtures for BP-27 (kit and pipeline extras). Loaded with import() only when Playwright
 * set window.__GTM_E2E__ outside a production build. Each fixture is written once per workspace
 * (idempotent across reloads); account states are set directly as state setup only, like the
 * BP-16/BP-17 fixtures. Kits are built through the real agent-11 path with the in-browser fake.
 * Nothing here is a real person, and nothing is ever sent.
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import type { ActionContext } from "@/lib/db/action";
import { buildKit } from "@/lib/meetings/kit";
import type { KitStage } from "@/lib/meetings/kit-stages";
import { getCapUsd, reserve, settle, spentOnDay, localDay } from "@/lib/cost/reservation";
import { fakeMeetingsDeps } from "./meetings-e2e";

export interface Bp27Seed {
  kit?: { stage: KitStage; seller?: "enterprise" | "smb" };
  askAnswer?: "cited" | "unanswerable";
  costCapSpent?: boolean;
  closedDeal?: { daysAgo: number; confirmed?: true };
  patternDeals?: number;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ts = (ms: number) => ms / 1000;

async function account(tx: PgClient, ws: string, domain: string, name: string, status: string): Promise<string> {
  const id = (await tx.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) returning id", [ws, domain, name])).rows[0].id;
  // State setup only (as the BP-16/BP-17 fixtures): the account is already at this status.
  await tx.query("set local session_replication_role = replica");
  await tx.query("update accounts set status = $2 where id = $1", [id, status]);
  await tx.query("set local session_replication_role = default");
  return id;
}

async function meeting(tx: PgClient, ws: string, accountId: string, o: { atMs: number; status: string; ext: string; kitStage?: KitStage }): Promise<string> {
  return (
    await tx.query<{ id: string }>(
      `insert into meetings (workspace_id, account_id, starts_at, attendee_tz, booking_source, external_id, status, kit_stage)
       values ($1, $2, to_timestamp($3), 'America/New_York', 'manual', $4, $5, $6) returning id`,
      [ws, accountId, ts(o.atMs), o.ext, o.status, o.kitStage ?? null],
    )
  ).rows[0].id;
}

/** A held meeting with a kit at `stage` and a confirmed outcome. */
async function heldStep(tx: PgClient, ws: string, accountId: string, stage: KitStage, atMs: number, ext: string): Promise<void> {
  const m = await meeting(tx, ws, accountId, { atMs, status: "held", ext });
  await tx.query("insert into meeting_kits (workspace_id, meeting_id, stage, kit_version, content) values ($1, $2, $3, 1, '{}'::jsonb)", [ws, m, stage]);
  await tx.query(
    `insert into meeting_outcomes (workspace_id, meeting_id, confirmed, next_step, next_step_date, objections)
     values ($1, $2, true, 'Next working session', (to_timestamp($3))::date, '{}')`,
    [ws, m, ts(atMs + 7 * DAY)],
  );
}

async function decidedDeal(tx: PgClient, ws: string, accountId: string, result: "won" | "lost", closedAtMs: number): Promise<string> {
  return (
    await tx.query<{ id: string }>(
      `insert into deals (workspace_id, account_id, stage, amount_est, lost_reason, closed_at, close_reason) values ($1, $2, $3, 12000, $4, to_timestamp($5), $6) returning id`,
      [ws, accountId, result, result === "lost" ? "no_budget" : null, ts(closedAtMs), result === "lost" ? "no_budget" : "champion"],
    )
  ).rows[0].id;
}

export async function seedBp27ForE2E(db: Db, ws: string, seed: Bp27Seed, nowMs: number, zone: string): Promise<void> {
  const ctx: ActionContext = { role: "owner", ws, actorId: null };

  if (seed.kit) {
    const k = seed.kit;
    const w = await db.writeOnce(`e2e.bp27.kit:${ws}`, async (tx) => {
      if (k.seller === "enterprise") {
        await tx.query(
          `update workspaces set product_profile = jsonb_set(coalesce(product_profile, '{"offering_kind": "product"}'::jsonb), '{customer_segment}', '"enterprise"') where id = $1`,
          [ws],
        );
      }
      const domain = "brightwell.example.com";
      const acc = await account(tx, ws, domain, "Brightwell", k.stage === "handoff" ? "won" : "opportunity");
      await tx.query("insert into people (workspace_id, account_id, name, title, email) values ($1, $2, 'Dana Reyes', 'Head of Support', $3)", [ws, acc, `dana@${domain}`]);
      const src = (
        await tx.query<{ id: string }>(
          "insert into sources (workspace_id, url, host, provenance, outcome, snapshot_text, content_hash, fetched_at) values ($1, $2, $3, 'search', 'ok', 'Our support team doubled to 40 people this quarter.', 'e2e-bp27', to_timestamp($4)) returning id",
          [ws, `https://${domain}/blog/hiring`, domain, ts(nowMs)],
        )
      ).rows[0].id;
      await tx.query(
        "insert into evidence_claims (workspace_id, subject, claim_text, quote, source_id, stated_or_inferred) values ($1, $2, 'Support team doubled to 40 people this quarter', 'support team doubled to 40 people', $3, 'stated')",
        [ws, domain, src],
      );
      if (k.stage === "handoff") {
        await decidedDeal(tx, ws, acc, "won", nowMs - DAY);
        // Research batches need step 0 for the current stage (T row).
        await tx.query(
          `insert into step0_inputs (workspace_id, stage, payload, completed_at)
           select id, current_stage, '{}'::jsonb, now() from workspaces where id = $1 and current_stage is not null
           on conflict (workspace_id, stage) do update set completed_at = now()`,
          [ws],
        );
      } else {
        await tx.query("insert into deals (workspace_id, account_id, stage, amount_est) values ($1, $2, 'evaluation', 12000)", [ws, acc]);
      }
      const m = await meeting(tx, ws, acc, { atMs: nowMs + 26 * HOUR, status: "booked", ext: "e2e-bp27-meeting", kitStage: k.stage });
      if (k.stage === "handoff") {
        await tx.query("insert into kit_artifacts (workspace_id, meeting_id, kind, body) values ($1, $2, 'lookalikes', $3)", [
          ws,
          m,
          "northwind.test, Northwind\nfabrikam.test, Fabrikam",
        ]);
      }
      return m;
    });
    const meetingId =
      w.result ?? (await db.query<{ id: string }>("select id from meetings where workspace_id = $1 and external_id = 'e2e-bp27-meeting'", [ws])).rows[0]?.id;
    if (meetingId) {
      const deps = fakeMeetingsDeps({});
      await buildKit(db, ctx, { meetingId, kind: k.stage, onlyIfMissing: true, model: deps.model, search: deps.search, nowMs });
    }
  }

  if (seed.costCapSpent) {
    const cap = await getCapUsd(db, ws);
    const spent = await spentOnDay(db, ws, localDay(nowMs, zone));
    if (spent < cap) {
      const r = await reserve(db, { ws, kind: "research", usd: cap - spent, nowMs, zone });
      if (r.ok) await settle(db, r.ledgerId, cap - spent);
    }
  }

  if (seed.closedDeal) {
    const c = seed.closedDeal;
    await db.writeOnce(`e2e.bp27.closed:${ws}`, async (tx) => {
      const acc = await account(tx, ws, "harbor.example.com", "Harbor", "won");
      const closedAt = nowMs - c.daysAgo * DAY;
      await heldStep(tx, ws, acc, "proposal", closedAt - 7 * DAY, "e2e-bp27-closed");
      const deal = await decidedDeal(tx, ws, acc, "won", closedAt);
      if (c.confirmed) {
        await tx.query(
          `insert into winloss_records (workspace_id, deal_id, status, answers, due_at, answered_at, confirmed_at)
           values ($1, $2, 'confirmed', $3::jsonb, to_timestamp($4), to_timestamp($5), to_timestamp($5))`,
          [ws, deal, JSON.stringify({ why_now: "Their support team doubled after the Series A", nearly_stopped: "Security review took three weeks" }), ts(closedAt + 30 * DAY), ts(closedAt + HOUR)],
        );
      }
    });
  }

  if (seed.patternDeals) {
    const n = seed.patternDeals;
    await db.writeOnce(`e2e.bp27.pattern:${ws}`, async (tx) => {
      for (let i = 0; i < n; i++) {
        const decided = nowMs - (n - i) * DAY;
        const acc = await account(tx, ws, `deal${i}.example.com`, `Deal ${i + 1}`, i % 2 ? "lost" : "won");
        const path: KitStage[] = ["discovery", "demo", "proposal"];
        for (const [j, stage] of path.entries()) await heldStep(tx, ws, acc, stage, decided - (path.length - j) * 7 * DAY, `e2e-bp27-p${i}-${j}`);
        await decidedDeal(tx, ws, acc, i % 2 ? "lost" : "won", decided);
      }
    });
  }
}
