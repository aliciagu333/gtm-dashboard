/**
 * BP-26 part 2 e2e fixtures (only when Playwright set window.__GTM_E2E__, never in production):
 * the rows the follow-up panels read. Rows a state-machine trigger would refuse (an account already
 * lost, a meeting already marked no-show) are written with triggers off inside one transaction,
 * as fixtures only; the follow-up tasks themselves are made by the real lib functions.
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { onNotNowReply } from "@/lib/followups/not-now";
import { onOutOfOffice } from "@/lib/followups/ooo-delegate";

export interface Bp26FollowupSeed {
  bulkPeople?: { count: number; suppressed?: number[] };
  notNow?: { daysAgo: number };
  meetingRequestDraft?: { timeZone: string | null; approved?: boolean };
  oooDelegate?: { suppressed?: boolean };
  lostAccount?: { lostDaysAgo: number; signalDaysAfterLoss: number | null; suppressed?: boolean };
  noShow?: { timeZone: string };
  referral?: { suppressed?: boolean };
  xssPayloads?: boolean;
}

const DAY = 86_400_000;
const XSS = ` <img src=x onerror="alert(1)"><script>alert(2)</script>`;
const T = (n: number) => `to_timestamp($${n}::double precision / 1000)`;
const OOO_TEXT =
  "I'm out of the office until Monday 14 December with limited access to email. For anything urgent please contact Sam Ortiz at sam.ortiz@brightwell.example.com.";

async function suppress(db: Db, ws: string, email: string): Promise<void> {
  const { createSuppressor } = await import("@/lib/suppression/suppress");
  await createSuppressor(db).suppress(ws, { email }, "reply_opt_out");
}

async function fixture<T>(db: Db, key: string, fn: (tx: PgClient) => Promise<T>): Promise<T | null> {
  const r = await db.writeOnce(`e2e.bp26:${key}`, async (tx) => {
    await tx.query("set local session_replication_role = replica");
    return fn(tx);
  });
  return r.result;
}

async function account(tx: PgClient, ws: string, o: { domain: string; name: string; status: string; light?: boolean }): Promise<string> {
  const r = await tx.query<{ id: string }>(
    "insert into accounts (workspace_id, domain_norm, name, status, universe_light) values ($1, $2, $3, $4, $5) returning id",
    [ws, o.domain, o.name, o.status, !!o.light],
  );
  return r.rows[0].id;
}

async function person(tx: PgClient, ws: string, accountId: string, o: { name: string; email: string; region?: string; zone?: string | null }): Promise<string> {
  // People keep their triggers (the email hash the do-not-contact checks read).
  await tx.query("set local session_replication_role = origin");
  const r = await tx.query<{ id: string }>(
    "insert into people (workspace_id, account_id, name, title, email, email_status, region, time_zone) values ($1, $2, $3, 'Head of Support', $4, 'valid', $5, $6) returning id",
    [ws, accountId, o.name, o.email, o.region ?? "us", o.zone ?? null],
  );
  await tx.query("set local session_replication_role = replica");
  return r.rows[0].id;
}

async function reply(tx: PgClient, ws: string, a: { accountId: string; personId: string; email: string; text: string; intent: string; status: string; auto?: boolean; atMs: number; key: string }): Promise<string> {
  // Replies keep their triggers (the provider ids and the reply stop, GC-C1).
  await tx.query("set local session_replication_role = origin");
  const r = await tx.query<{ id: string }>(
    `insert into replies (workspace_id, person_id, account_id, from_address, received_at, folder, is_auto_reply, source, intent, intent_by, status, provider_message_id, thread_id)
     values ($1, $2, $3, $4, ${T(5)}, 'inbox', $6, 'gmail_check', $7, 'code', $8, $9, $10) returning id`,
    [ws, a.personId, a.accountId, a.email, a.atMs, !!a.auto, a.intent, a.status, `<${a.key}@mail.example.com>`, `thread-${a.key}`],
  );
  await tx.query("insert into reply_bodies (reply_id, workspace_id, subject, body_text) values ($1, $2, 'Re: Support onboarding', $3)", [r.rows[0].id, ws, a.text]);
  await tx.query("set local session_replication_role = replica");
  return r.rows[0].id;
}

export async function seedFollowupsForE2E(db: Db, ws: string, cfg: Bp26FollowupSeed, o: { nowMs: number; zone: string }): Promise<void> {
  const now = o.nowMs;
  const x = cfg.xssPayloads ? XSS : "";
  const dana = `Dana Reyes${x}`;

  if (cfg.bulkPeople) {
    const b = cfg.bulkPeople;
    const emails = await fixture(db, "bulk", async (tx) => {
      const out: string[] = [];
      for (let i = 0; i < b.count; i++) {
        const a = Math.floor(i / 5);
        const domain = `c${a + 1}.example.com`;
        let acc = (await tx.query<{ id: string }>("select id from accounts where workspace_id = $1 and domain_norm = $2", [ws, domain])).rows[0]?.id;
        acc ??= await account(tx, ws, { domain, name: `Company ${a + 1}`, status: "universe", light: true });
        const email = `p${i + 1}@${domain}`;
        await person(tx, ws, acc, { name: `Person ${i + 1}`, email, region: "unknown" });
        out.push(email);
      }
      return out;
    });
    for (const i of b.suppressed ?? []) if (emails?.[i]) await suppress(db, ws, emails[i]);
  }

  if (cfg.lostAccount) {
    const l = cfg.lostAccount;
    const lostAt = now - l.lostDaysAgo * DAY;
    await fixture(db, "lost", async (tx) => {
      const acc = await account(tx, ws, { domain: "brightwell.example.com", name: "Brightwell Freight", status: "lost" });
      await person(tx, ws, acc, { name: dana, email: "dana@brightwell.example.com" });
      await tx.query(`insert into account_status_history (workspace_id, account_id, "from", "to", reason, at) values ($1, $2, 'opportunity', 'lost', 'closed lost: timing', ${T(3)})`, [ws, acc, lostAt]);
      if (l.signalDaysAfterLoss !== null) {
        const pub = lostAt + l.signalDaysAfterLoss * DAY;
        const s = await tx.query<{ id: string }>(
          `insert into sources (workspace_id, url, publisher, kind, host, provenance, outcome, snapshot_text, content_hash, signal, published_at, fetched_at)
           values ($1, 'https://brightwell.example.com/news/launch', 'Brightwell', 'web_page', 'brightwell.example.com', 'search', 'ok', 'Brightwell launches a new product', 'h-e2e-launch', 'launch', ${T(2)}, ${T(2)}) returning id`,
          [ws, pub],
        );
        await tx.query(
          "insert into evidence_claims (workspace_id, subject, claim_text, quote, source_id, stated_or_inferred, excerpt_found, quote_start, quote_end, checked_at) values ($1, 'brightwell.example.com', 'Launched a new product', 'Brightwell launches a new product', $2, 'stated', true, 0, 33, now())",
          [ws, s.rows[0].id],
        );
      }
    });
    if (l.suppressed) await suppress(db, ws, "dana@brightwell.example.com");
  }

  if (cfg.notNow) {
    const at = now - cfg.notNow.daysAgo * DAY;
    const replyId = await fixture(db, "notnow", async (tx) => {
      const acc = await account(tx, ws, { domain: "brightwell.example.com", name: "Brightwell Freight", status: "replied" });
      const p = await person(tx, ws, acc, { name: dana, email: "dana@brightwell.example.com" });
      return reply(tx, ws, { accountId: acc, personId: p, email: "dana@brightwell.example.com", text: `Not right now, maybe next quarter.${x}`, intent: "not_now", status: "handled", atMs: at, key: "notnow" });
    });
    if (replyId) await onNotNowReply(db, { replyId, nowMs: at });
  }

  if (cfg.meetingRequestDraft) {
    const m = cfg.meetingRequestDraft;
    await fixture(db, "slots", async (tx) => {
      const acc = await account(tx, ws, { domain: "quayside.example.com", name: "Quayside Logistics", status: "replied" });
      const p = await person(tx, ws, acc, { name: dana, email: "dana@quayside.example.com", region: "uk", zone: m.timeZone });
      const r = await reply(tx, ws, { accountId: acc, personId: p, email: "dana@quayside.example.com", text: `This is timely. Can we talk next week?${x}`, intent: "meeting_request", status: "waiting_owner", atMs: now - 3_600_000, key: "slots" });
      const d = await tx.query<{ id: string }>(
        "insert into reply_drafts (workspace_id, reply_id, intent, action, decision, version, status, review) values ($1, $2, 'meeting_request', 'book', 'Offer times', 1, $3, 'ok') returning id",
        [ws, r, m.approved ? "approved" : "draft"],
      );
      await tx.query("insert into message_bodies (workspace_id, reply_draft_id, version, subject, body, author) values ($1, $2, 1, 'Re: Support onboarding', $3, 'agent')", [
        ws,
        d.rows[0].id,
        "Hi Dana,\n\nHappy to talk. Would either of these work?\n\nAvery",
      ]);
      if (m.approved) {
        await tx.query("set local session_replication_role = origin");
        await tx.query("select approval_gate($1::uuid, 'user', 'click', true, 'owner')", [ws]);
        await tx.query(
          "insert into approvals (workspace_id, subject_type, subject_id, subject_version, method, content_hash, rule_version) values ($1, 'reply', $2, 1, 'single', $3, 'bp09-v1')",
          [ws, d.rows[0].id, "a".repeat(64)],
        );
      }
    });
  }

  if (cfg.oooDelegate) {
    if (cfg.oooDelegate.suppressed) await suppress(db, ws, "sam.ortiz@brightwell.example.com");
    const replyId = await fixture(db, "ooo", async (tx) => {
      const acc = await account(tx, ws, { domain: "brightwell.example.com", name: "Brightwell Freight", status: "in_sequence" });
      const p = await person(tx, ws, acc, { name: dana, email: "dana@brightwell.example.com" });
      return reply(tx, ws, { accountId: acc, personId: p, email: "dana@brightwell.example.com", text: `${OOO_TEXT}${x}`, intent: "out_of_office", status: "handled", auto: true, atMs: now - 3_600_000, key: "ooo" });
    });
    if (replyId) await onOutOfOffice(db, { replyId, nowMs: now, zone: o.zone });
  }

  if (cfg.referral) {
    if (cfg.referral.suppressed) await suppress(db, ws, "jo@northwind.example.com");
    await fixture(db, "referral", async (tx) => {
      const acc = await account(tx, ws, { domain: "harborline.example.com", name: "Harborline", status: "replied" });
      const p = await person(tx, ws, acc, { name: `Lee Park${x}`, email: "lee@harborline.example.com" });
      return reply(tx, ws, { accountId: acc, personId: p, email: "lee@harborline.example.com", text: `Not me, but talk to Jo Kim at Northwind, jo@northwind.example.com.${x}`, intent: "referral", status: "handled", atMs: now - 3_600_000, key: "referral" });
    });
  }

  if (cfg.noShow) {
    const z = cfg.noShow.timeZone;
    await fixture(db, "noshow", async (tx) => {
      const acc = await account(tx, ws, { domain: "brightwell.example.com", name: "Brightwell Freight", status: "meeting" });
      const p = await person(tx, ws, acc, { name: dana, email: "dana@brightwell.example.com", zone: z });
      await tx.query(
        `insert into meetings (workspace_id, account_id, person_id, starts_at, booking_source, external_id, status) values ($1, $2, $3, ${T(4)}, 'manual', 'e2e-noshow', 'no_show')`,
        [ws, acc, p, now - 3_600_000],
      );
    });
  }
}
