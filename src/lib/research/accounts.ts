/**
 * Accounts and people, with dedupe (F-S2-13, AI-42, DB-09). The same normalized domain is the
 * same company (an upsert on the declared key); a same-name company on another domain, or a
 * registry id already held by another domain, is never merged automatically: it opens a
 * "Same company?" question. People are the same when the email matches (trimmed, lower-case),
 * then a LinkedIn URL the founder entered; a name match at the same company is a "Same
 * person?" question. Expired questions keep records apart (the safe default).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { nowMs } from "../clock";
import { normalizeDomain } from "./domain";
import { domainHash, emailHash, normalizeEmail } from "../suppression/hash";

export { normalizeDomain } from "./domain";

const DAY = 86_400_000;
const QUESTION_DAYS = 7;
const KEEP_APART = "keep_apart";

export const ACCOUNT_MESSAGES = {
  domain: "Enter the company's website, like acme.com.",
  name: "Enter the company's name.",
  personName: "Enter the person's name.",
  email: "That email address doesn't look right.",
  linkedinOrigin: "A LinkedIn address can only be one you typed in yourself.",
  account: "That company isn't in your list.",
  question: "That question was already answered or has closed.",
} as const;

const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.trim().length > 0 && v.trim().length <= max;

async function openDedupeQuestion(tx: PgClient, ws: string, question: string, unlocks: string): Promise<string> {
  const r = await tx.query<{ id: string }>(
    `insert into agent_questions (workspace_id, question, options, safe_default, expires_at, unlocks)
     values ($1, $2, $3::jsonb, $4, to_timestamp($5 / 1000.0), $6) returning id`,
    [
      ws,
      question,
      JSON.stringify([
        { id: "same", label: "Yes" },
        { id: KEEP_APART, label: "No" },
      ]),
      KEEP_APART,
      nowMs() + QUESTION_DAYS * DAY,
      unlocks,
    ],
  );
  return r.rows[0].id;
}

// --- accounts -----------------------------------------------------------------------------

export interface UpsertAccountInput {
  domain: string;
  name: string;
  registryId?: string | null;
  idempotencyId: string;
}

export async function upsertAccount(
  db: Db,
  ctx: ActionContext,
  input: UpsertAccountInput,
): Promise<ActionResult<{ accountId: string; created: boolean }>> {
  const domain = typeof input.domain === "string" ? normalizeDomain(input.domain) : null;
  return runAction(db, ctx, {
    name: "account.upsert",
    idempotencyId: input.idempotencyId,
    input,
    subject: domain ?? undefined,
    validate: () => (domain === null ? ACCOUNT_MESSAGES.domain : isText(input.name, 300) ? true : ACCOUNT_MESSAGES.name),
    run: async (tx) => {
      const name = input.name.trim();
      const registry = input.registryId?.trim() || null;
      const hash = await domainHash(tx, domain!);
      const r = await tx.query<{ id: string; created: boolean }>(
        `insert into accounts (workspace_id, domain_norm, domain_hash, name, registry_ids)
         values ($1, $2, $3, $4, $5::jsonb)
         on conflict (workspace_id, domain_norm) do update
           set name = excluded.name,
               registry_ids = case when excluded.registry_ids <> '[]'::jsonb and not accounts.registry_ids @> excluded.registry_ids
                                   then accounts.registry_ids || excluded.registry_ids else accounts.registry_ids end
         returning id, (xmax = 0) as created`,
        [ctx.ws, domain, hash, name, JSON.stringify(registry ? [registry] : [])],
      );
      const { id, created } = r.rows[0];
      if (created) {
        // AI-42: same name or same registry id on another domain is a question, never a merge.
        const twins = await tx.query<{ id: string; name: string; domain_norm: string }>(
          `select id, name, domain_norm from accounts
            where workspace_id = $1 and id <> $2 and status <> 'parked'
              and (lower(btrim(name)) = lower($3) or ($4::text is not null and registry_ids @> jsonb_build_array($4::text)))
            order by created_at limit 3`,
          [ctx.ws, id, name, registry],
        );
        for (const t of twins.rows) {
          await openDedupeQuestion(
            tx,
            ctx.ws,
            `Same company? ${t.name} (${t.domain_norm}) and ${name} (${domain}) look alike. Are they one company?`,
            `dedupe:company:${t.id}:${id}`,
          );
        }
      }
      return { accountId: id, created };
    },
  });
}

// --- people -------------------------------------------------------------------------------

export interface AddPersonInput {
  accountId: string;
  name: string;
  email?: string | null;
  linkedinUrl?: string | null;
  linkedinOrigin?: "founder_entered" | "public_page_link" | null;
  title?: string | null;
  idempotencyId: string;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

function validatePerson(input: AddPersonInput): true | string {
  if (!isText(input.name, 300)) return ACCOUNT_MESSAGES.personName;
  if (input.email != null && input.email.trim() !== "" && !EMAIL_RE.test(input.email.trim())) return ACCOUNT_MESSAGES.email;
  if (input.linkedinUrl != null && input.linkedinUrl.trim() !== "") {
    if (input.linkedinOrigin !== "founder_entered" && input.linkedinOrigin !== "public_page_link") return ACCOUNT_MESSAGES.linkedinOrigin;
  }
  return true;
}

export async function addPerson(
  db: Db,
  ctx: ActionContext,
  input: AddPersonInput,
): Promise<ActionResult<{ personId: string; created: boolean; questionId: string | null }>> {
  const acct = await db.query<{ id: string }>("select id from accounts where id::text = $1 and workspace_id = $2", [input.accountId, ctx.ws]);
  if (!acct.rows[0]) return { ok: false, code: "invalid", message: ACCOUNT_MESSAGES.account };
  return runAction(db, ctx, {
    name: "person.add",
    idempotencyId: input.idempotencyId,
    input,
    subject: input.accountId,
    validate: () => validatePerson(input),
    run: async (tx) => {
      const email = input.email?.trim() ? normalizeEmail(input.email) : null;
      const linkedin = input.linkedinUrl?.trim() || null;
      // 1. Email (F-S2-13): the same address is the same person, whatever its case or spacing.
      if (email) {
        const same = await tx.query<{ id: string }>("select id from people where workspace_id = $1 and email = $2", [ctx.ws, email]);
        if (same.rows[0]) return { personId: same.rows[0].id, created: false, questionId: null };
      }
      // 2. A LinkedIn URL dedupes only when the founder entered it.
      if (linkedin && input.linkedinOrigin === "founder_entered") {
        const same = await tx.query<{ id: string }>(
          "select id from people where workspace_id = $1 and linkedin_url = $2 and linkedin_url_origin = 'founder_entered'",
          [ctx.ws, linkedin],
        );
        if (same.rows[0]) return { personId: same.rows[0].id, created: false, questionId: null };
      }
      const name = input.name.trim();
      const ins = await tx.query<{ id: string }>(
        `insert into people (workspace_id, account_id, name, title, email, email_hash, linkedin_url, linkedin_url_origin)
         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
        [ctx.ws, input.accountId, name, input.title?.trim() || null, email, email ? await emailHash(tx, email) : null, linkedin, linkedin ? input.linkedinOrigin : null],
      );
      const personId = ins.rows[0].id;
      // 3. The same name at the same company is a question, never an automatic merge.
      const twin = await tx.query<{ id: string; name: string }>(
        `select id, name from people where account_id = $1 and id <> $2 and lower(btrim(name)) = lower($3)
          order by created_at limit 1`,
        [input.accountId, personId, name],
      );
      let questionId: string | null = null;
      if (twin.rows[0]) {
        questionId = await openDedupeQuestion(
          tx,
          ctx.ws,
          `Same person? ${twin.rows[0].name} and ${name} at the same company share a name. Are they one person?`,
          `dedupe:person:${twin.rows[0].id}:${personId}`,
        );
      }
      return { personId, created: true, questionId };
    },
  });
}

// --- DEDUPE.answer --------------------------------------------------------------------------

async function mergePeople(tx: PgClient, keep: string, drop: string): Promise<void> {
  // Fill what the kept record lacks, repoint sends and replies, then remove the duplicate.
  const d = await tx.query<{ email: string | null; email_hash: string | null; title: string | null; linkedin_url: string | null; linkedin_url_origin: string | null }>(
    "select email, email_hash, title, linkedin_url, linkedin_url_origin from people where id = $1",
    [drop],
  );
  const row = d.rows[0];
  if (!row) return;
  await tx.query("update sends set person_id = $1 where person_id = $2", [keep, drop]);
  await tx.query("update replies set person_id = $1 where person_id = $2", [keep, drop]);
  await tx.query("delete from people where id = $1", [drop]);
  await tx.query(
    `update people set email = coalesce(email, $2), email_hash = coalesce(email_hash, $3), title = coalesce(title, $4),
            linkedin_url = coalesce(linkedin_url, $5), linkedin_url_origin = case when linkedin_url is null then $6 else linkedin_url_origin end
      where id = $1`,
    [keep, row.email, row.email_hash, row.title, row.linkedin_url, row.linkedin_url_origin],
  );
}

async function mergeAccounts(tx: PgClient, ws: string, keep: string, drop: string): Promise<void> {
  // The duplicate is retired, not deleted (its history is append-only): its people move to the
  // kept account (merged by email), its checks go, and it is parked with the reason (D362).
  const kept = await tx.query<{ domain_norm: string }>("select domain_norm from accounts where id = $1 and workspace_id = $2", [keep, ws]);
  if (!kept.rows[0]) return;
  const people = await tx.query<{ id: string; email: string | null }>("select id, email from people where account_id = $1", [drop]);
  for (const p of people.rows) {
    const same = p.email
      ? await tx.query<{ id: string }>("select id from people where account_id = $1 and email = $2", [keep, p.email])
      : { rows: [] as { id: string }[] };
    if (same.rows[0]) await mergePeople(tx, same.rows[0].id, p.id);
    else await tx.query("update people set account_id = $1 where id = $2", [keep, p.id]);
  }
  await tx.query("update sends set account_id = $1 where account_id = $2", [keep, drop]);
  await tx.query("update replies set account_id = $1 where account_id = $2", [keep, drop]);
  await tx.query("delete from criterion_checks where account_id = $1", [drop]);
  await tx.query(
    `update accounts set disqualifier = $2, status_reason = $2,
            status = case when status in ('universe','watch','queued','awaiting_owner','approved') then 'parked' else status end
      where id = $1`,
    [drop, `Same company as ${kept.rows[0].domain_norm}`],
  );
}

export async function answerDedupe(
  db: Db,
  ctx: ActionContext,
  input: { questionId: string; same: boolean; idempotencyId: string },
): Promise<ActionResult<{ merged: boolean }>> {
  return runAction(db, ctx, {
    name: "dedupe.answer",
    idempotencyId: input.idempotencyId,
    input,
    subject: input.questionId,
    validate: () => (typeof input.same === "boolean" && /^[0-9a-f-]{36}$/i.test(input.questionId) ? true : ACCOUNT_MESSAGES.question),
    run: async (tx) => {
      const q = await tx.query<{ unlocks: string | null }>(
        "update agent_questions set status = 'answered', answer = $3 where id = $1 and workspace_id = $2 and status = 'open' returning unlocks",
        [input.questionId, ctx.ws, input.same ? "same" : KEEP_APART],
      );
      const unlocks = q.rows[0]?.unlocks ?? "";
      const m = /^dedupe:(company|person):([0-9a-f-]{36}):([0-9a-f-]{36})$/i.exec(unlocks);
      if (!input.same || !m) return { merged: false };
      if (m[1] === "person") await mergePeople(tx, m[2], m[3]);
      else await mergeAccounts(tx, ctx.ws, m[2], m[3]);
      return { merged: true };
    },
  });
}

/** Open dedupe questions for the Settings agent-questions list (DEDUPE.answer). */
export async function openDedupeQuestions(db: Db, ws: string): Promise<{ id: string; question: string; kind: "company" | "person" }[]> {
  const r = await db.query<{ id: string; question: string; unlocks: string }>(
    "select id, question, unlocks from agent_questions where workspace_id = $1 and status = 'open' and unlocks like 'dedupe:%' order by created_at",
    [ws],
  );
  return r.rows.map((x) => ({ id: x.id, question: x.question, kind: x.unlocks.startsWith("dedupe:person") ? "person" : "company" }));
}
