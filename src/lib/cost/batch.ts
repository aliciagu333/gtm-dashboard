/**
 * Batch submissions and their results (BP-03d, bugs AI-22/AI-28/AI-29). The founder's cap covers
 * batches too, even though Anthropic bills them up to 24 hours later:
 *   - a batch reserves its WHOLE worst-case cost at submission, all or nothing (AI-22);
 *   - every request gets a short opaque custom_id (^[A-Za-z0-9_-]{1,64}$) stored in batch_items
 *     with its workspace_id; results are matched only through that table, never by order, and a
 *     result for another workspace's id is ignored (AI-28);
 *   - a new request shape must have run once synchronously (a dry run) before it is batched, so
 *     a bad parameter fails in seconds, not after hours (AI-29);
 *   - every outcome is handled: succeeded is stored and settled at the batch price; errored
 *     (server), expired and canceled are not billed, so they are released and re-queued;
 *     errored invalid_request is released and flagged; nothing stays pending, and an item still
 *     pending after 6 hours falls back to a synchronous re-queue (AI-29).
 * The HTTP submission itself is injected (`send`); BP-05a wires the real Batch API.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import type { Usage } from "../ai/types";
import { costFromUsage } from "./prices";
import { releaseTx, reserveManyTx, settleTx, type JobKind, type RefusalCode } from "./reservation";

export const CUSTOM_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const BATCH_SLA_MS = 6 * 60 * 60 * 1000;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";

function cryptoRandom(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] / 2 ** 32;
}

/** A short opaque id: "b_" + 22 characters from the allowed alphabet (24 chars, never ":"). */
export function newCustomId(random: () => number = cryptoRandom): string {
  let id = "b_";
  for (let i = 0; i < 22; i++) {
    const r = Math.min(Math.max(random(), 0), 0.999999999);
    id += ALPHABET[Math.floor(r * ALPHABET.length)];
  }
  return id;
}

export async function recordDryRun(db: Db, args: { ws: string; shapeKey: string; nowMs: number }): Promise<void> {
  await db.writeInfra(`batch-shape:${args.ws}:${args.shapeKey}:${crypto.randomUUID()}`, async (tx) => {
    await tx.query(
      `insert into batch_shapes (workspace_id, shape_key, verified_at) values ($1, $2, to_timestamp($3 / 1000.0))
       on conflict (workspace_id, shape_key) do update set verified_at = excluded.verified_at`,
      [args.ws, args.shapeKey, args.nowMs],
    );
  });
}

async function shapeVerified(db: Db, ws: string, shapeKey: string): Promise<boolean> {
  const r = await db.query("select 1 from batch_shapes where workspace_id = $1 and shape_key = $2", [ws, shapeKey]);
  return r.rows.length > 0;
}

export interface BatchItemInput {
  accountRef: string;
  worstUsd: number;
}

export interface SubmittedItem {
  customId: string;
  accountRef: string;
}

export type SubmitResult =
  | { ok: true; items: SubmittedItem[]; providerBatchId: string }
  | { ok: false; code: RefusalCode | "dry_run_needed"; message: string };

/** Insert the reservation and the batch_items rows in one open transaction (all or nothing). */
export async function reserveBatchTx(
  tx: PgClient,
  args: { ws: string; kind: JobKind; items: BatchItemInput[]; nowMs: number; zone: string; bulkRunId?: string | null },
): Promise<{ ok: true; items: SubmittedItem[] } | { ok: false; code: RefusalCode; message: string }> {
  const res = await reserveManyTx(tx, {
    ws: args.ws,
    kind: args.kind,
    nowMs: args.nowMs,
    zone: args.zone,
    bulkRunId: args.bulkRunId ?? null,
    amounts: args.items.map((i) => i.worstUsd),
  });
  if (!res.ok) return { ok: false, code: res.code, message: res.message };
  const items: SubmittedItem[] = [];
  for (let i = 0; i < args.items.length; i++) {
    const customId = newCustomId();
    await tx.query(
      `insert into batch_items (workspace_id, custom_id, bulk_run_id, ledger_id, account_ref, status, submitted_at)
       values ($1, $2, $3, $4, $5, 'pending', to_timestamp($6 / 1000.0))`,
      [args.ws, customId, args.bulkRunId ?? null, res.ledgerIds[i], args.items[i].accountRef, args.nowMs],
    );
    items.push({ customId, accountRef: args.items[i].accountRef });
  }
  return { ok: true, items };
}

export async function submitBatch(
  db: Db,
  args: {
    ws: string;
    kind: JobKind;
    shapeKey: string;
    items: BatchItemInput[];
    nowMs: number;
    zone: string;
    send: (items: SubmittedItem[]) => Promise<string>;
  },
): Promise<SubmitResult> {
  if (!(await shapeVerified(db, args.ws, args.shapeKey))) {
    return {
      ok: false,
      code: "dry_run_needed",
      message: "This kind of request hasn't been tried yet. We run one on its own first, then send the rest as a batch.",
    };
  }
  const out = await db.writeInfra(`batch-submit:${crypto.randomUUID()}`, (tx) => reserveBatchTx(tx, args));
  const reserved = out.result;
  if (!reserved) throw new Error("batch reservation was not applied");
  if (!reserved.ok) return reserved;
  let providerBatchId: string;
  try {
    providerBatchId = await args.send(reserved.items);
  } catch (e) {
    // Never sent: nothing will be billed, so release every reservation.
    await db.writeInfra(`batch-unsent:${crypto.randomUUID()}`, async (tx) => {
      for (const it of reserved.items) await finishItemTx(tx, args.ws, it.customId, "requeued", null, String(e));
    });
    throw e;
  }
  await db.writeInfra(`batch-sent:${providerBatchId}:${crypto.randomUUID()}`, async (tx) => {
    await tx.query("update batch_items set provider_batch_id = $2 where workspace_id = $1 and custom_id = any($3::text[])", [
      args.ws,
      providerBatchId,
      reserved.items.map((i) => i.customId),
    ]);
  });
  return { ok: true, items: reserved.items, providerBatchId };
}

// --- results --------------------------------------------------------------------------------

export interface BatchResultLine {
  custom_id: string;
  result:
    | { type: "succeeded"; message: { model: string; usage: Usage; content: unknown[] } }
    | { type: "errored"; error: { type?: string; error?: { type?: string; message?: string } } }
    | { type: "expired" }
    | { type: "canceled" };
}

export interface ApplyResult {
  stored: Array<{ accountRef: string; text: string | null }>;
  requeued: string[];
  flagged: string[];
  /** custom_ids that match no pending item of this workspace (ignored). */
  unknown: string[];
}

async function finishItemTx(
  tx: PgClient,
  ws: string,
  customId: string,
  status: "succeeded" | "requeued" | "flagged",
  text: string | null,
  error: string | null,
  settledUsd?: number,
): Promise<void> {
  const r = await tx.query<{ ledger_id: string | null }>(
    "update batch_items set status = $3, result_text = $4, error = $5 where workspace_id = $1 and custom_id = $2 returning ledger_id",
    [ws, customId, status, text, error],
  );
  const ledgerId = r.rows[0]?.ledger_id;
  if (!ledgerId) return;
  if (status === "succeeded") await settleTx(tx, ledgerId, settledUsd ?? 0);
  else await releaseTx(tx, ledgerId);
}

function firstText(content: unknown[]): string | null {
  for (const b of content) {
    if (b && typeof b === "object" && (b as { type?: unknown }).type === "text") return String((b as { text?: unknown }).text ?? "");
  }
  return null;
}

/** Apply a batch's result lines, matched only by custom_id within this workspace (AI-28/29). */
export async function applyBatchResults(db: Db, ws: string, lines: BatchResultLine[], _opts: { nowMs: number }): Promise<ApplyResult> {
  const out: ApplyResult = { stored: [], requeued: [], flagged: [], unknown: [] };
  await db.writeInfra(`batch-results:${crypto.randomUUID()}`, async (tx) => {
    for (const line of lines) {
      const found = await tx.query<{ account_ref: string }>(
        "select account_ref from batch_items where workspace_id = $1 and custom_id = $2 and status = 'pending'",
        [ws, line.custom_id],
      );
      if (found.rows.length === 0) {
        out.unknown.push(line.custom_id);
        continue;
      }
      const account = found.rows[0].account_ref;
      const res = line.result;
      if (res.type === "succeeded") {
        const usd = costFromUsage(res.message.model, res.message.usage, { batch: true }).usd;
        const text = firstText(res.message.content ?? []);
        await finishItemTx(tx, ws, line.custom_id, "succeeded", text, null, usd);
        out.stored.push({ accountRef: account, text });
      } else if (res.type === "errored" && res.error?.error?.type === "invalid_request_error") {
        await finishItemTx(tx, ws, line.custom_id, "flagged", null, res.error.error.message ?? "invalid request");
        out.flagged.push(account);
      } else {
        const why = res.type === "errored" ? (res.error?.error?.message ?? "server error") : res.type;
        await finishItemTx(tx, ws, line.custom_id, "requeued", null, why);
        out.requeued.push(account);
      }
    }
  });
  return out;
}

/** Items still pending past the 6-hour SLA are re-queued to run synchronously (AI-29). */
export async function requeueOverdue(db: Db, ws: string, opts: { nowMs: number }): Promise<string[]> {
  const due = await db.query<{ custom_id: string; account_ref: string }>(
    `select custom_id, account_ref from batch_items
      where workspace_id = $1 and status = 'pending' and submitted_at < to_timestamp($2 / 1000.0)
      order by submitted_at, account_ref`,
    [ws, opts.nowMs - BATCH_SLA_MS],
  );
  if (due.rows.length === 0) return [];
  await db.writeInfra(`batch-sla:${crypto.randomUUID()}`, async (tx) => {
    for (const r of due.rows) await finishItemTx(tx, ws, r.custom_id, "requeued", null, "not finished within 6 hours");
  });
  return due.rows.map((r) => r.account_ref);
}
