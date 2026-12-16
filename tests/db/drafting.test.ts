// BP-07 database rung: the drafting tables (DATA_MODEL §3c, D390) and their triggers. Runs under
// `pnpm test:db` (node --test via tsx), like tests/db/mail.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { seedAccount, seedLegalIdentity } from "../support/drafting";
import { saveSequence } from "../../src/lib/drafts/store";
import { renderFooter } from "../../src/lib/compliance/footer";
import { goodDraft, LEGAL, SENDER } from "../support/drafting";

const body = (footer = renderFooter(LEGAL, SENDER)) => {
  const d = goodDraft();
  return [d.greeting, d.sentences.map((s) => s.text).join(" "), d.signoff, footer].join("\n\n");
};

test("BP-07 creates voice_profiles, sequences, sequence_steps, message_bodies and legal_identity", async () => {
  const db = await openMemoryDb();
  try {
    const r = await db.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public' and table_name in ('voice_profiles','sequences','sequence_steps','message_bodies','legal_identity')",
    );
    assert.deepEqual(r.rows.map((x) => x.table_name).sort(), ["legal_identity", "message_bodies", "sequence_steps", "sequences", "voice_profiles"]);
  } finally {
    await db.close();
  }
});

test("one live sequence per account", async () => {
  const db = await openMemoryDb();
  try {
    const { ws, accountId } = await seedAccount(db);
    await db.query("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'draft')", [ws, accountId]);
    await assert.rejects(db.query("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 2, 'draft')", [ws, accountId]));
  } finally {
    await db.close();
  }
});

test("a step cannot become ready while its body lacks the footer (T + App, GC-F1)", async () => {
  const db = await openMemoryDb();
  try {
    const { ws, accountId, personId } = await seedAccount(db);
    await seedLegalIdentity(db, ws);
    const seqId = (await db.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'draft') returning id", [ws, accountId])).rows[0].id;
    const stepId = (
      await db.query<{ id: string }>(
        "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, $3, 1, 0, 'email', 'draft', 'k-1') returning id",
        [ws, seqId, personId],
      )
    ).rows[0].id;
    await db.query("insert into message_bodies (workspace_id, step_id, subject, body, author, claim_ids) values ($1, $2, 'support onboarding', $3, 'agent', '{}')", [ws, stepId, body("")]);
    await assert.rejects(db.query("update sequence_steps set status = 'ready' where id = $1", [stepId]), /footer/i);
  } finally {
    await db.close();
  }
});

test("a blank field in the saved identity keeps every step from becoming ready (GC-F2, D395)", async () => {
  const db = await openMemoryDb();
  try {
    const { ws, accountId, personId } = await seedAccount(db);
    await db.query(
      "insert into legal_identity (workspace_id, legal_entity, postal_address, privacy_url) values ($1, $2, '  ', $3)",
      [ws, LEGAL.legal_entity, LEGAL.privacy_url],
    );
    const seqId = (await db.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'draft') returning id", [ws, accountId])).rows[0].id;
    const stepId = (
      await db.query<{ id: string }>(
        "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, $3, 1, 0, 'email', 'draft', 'k-1') returning id",
        [ws, seqId, personId],
      )
    ).rows[0].id;
    // The body carries every other footer part; with a blank address the identity is incomplete.
    await db.query("insert into message_bodies (workspace_id, step_id, subject, body, author, claim_ids) values ($1, $2, 'support onboarding', $3, 'agent', '{}')", [ws, stepId, body()]);
    await assert.rejects(db.query("update sequence_steps set status = 'ready' where id = $1", [stepId]), /footer identity/i);
  } finally {
    await db.close();
  }
});

test("queued -> awaiting_owner needs a ready sequence (every step ready)", async () => {
  const db = await openMemoryDb();
  try {
    const { ws, accountId, personId } = await seedAccount(db, { status: "queued" });
    await seedLegalIdentity(db, ws);
    const seq = await saveSequence(db, { role: "owner", ws, actorId: null }, {
      accountId,
      steps: [
        { personId, stepNo: 1, dayOffset: 0, channel: "email", subject: "support onboarding", body: body(), claimIds: [] },
        { personId, stepNo: 2, dayOffset: 4, channel: "email", subject: "Re: support onboarding", body: body(), claimIds: [] },
      ],
    });
    assert.equal(seq.ok, true);
    // Steps are drafts until the reviewer and code checks mark them ready: the guard refuses.
    await assert.rejects(db.query("update accounts set status = 'awaiting_owner' where id = $1", [accountId]), /sequence/i);
  } finally {
    await db.close();
  }
});

test("a human reply cancels every unsent step of the account; auto-replies do not (GC-C1 re-test, D162)", async () => {
  const db = await openMemoryDb();
  try {
    const { ws, accountId, personId } = await seedAccount(db, { status: "in_sequence" });
    const seqId = (await db.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'approved') returning id", [ws, accountId])).rows[0].id;
    for (const [n, status] of [[1, "sent"], [2, "scheduled"], [3, "approved"]] as const) {
      await db.query(
        "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, $3, $4, $5, 'email', $6, $7)",
        [ws, seqId, personId, n, n * 4, status, `k-${n}`],
      );
    }
    await db.query(
      "insert into replies (workspace_id, account_id, person_id, gmail_message_id, thread_id, from_address, received_at, is_auto_reply) values ($1, $2, $3, 'g-ooo', 't-1', 'dana@brightwell.example.com', now(), true)",
      [ws, accountId, personId],
    );
    let r = await db.query<{ status: string }>("select status from sequence_steps where sequence_id = $1 order by step_no", [seqId]);
    assert.deepEqual(r.rows.map((x) => x.status), ["sent", "scheduled", "approved"]);
    await db.query(
      "insert into replies (workspace_id, account_id, person_id, gmail_message_id, thread_id, from_address, received_at, is_auto_reply) values ($1, $2, $3, 'g-1', 't-1', 'dana@brightwell.example.com', now(), false)",
      [ws, accountId, personId],
    );
    r = await db.query<{ status: string }>("select status from sequence_steps where sequence_id = $1 order by step_no", [seqId]);
    assert.deepEqual(r.rows.map((x) => x.status), ["sent", "cancelled", "cancelled"]);
  } finally {
    await db.close();
  }
});

test("sends.step_id references sequence_steps", async () => {
  const db = await openMemoryDb();
  try {
    const r = await db.query<{ n: number }>(
      `select count(*)::int as n from information_schema.referential_constraints rc
         join information_schema.key_column_usage k on k.constraint_name = rc.constraint_name
        where k.table_name = 'sends' and k.column_name = 'step_id'`,
    );
    assert.equal(r.rows[0].n, 1);
  } finally {
    await db.close();
  }
});
