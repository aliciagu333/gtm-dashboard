/**
 * The one action wrapper (rail BR-3, browser form). Every state-changing action runs through
 * runAction: it validates input, checks the founder's role (v1: Owner), claims an idempotency
 * key, checks an optional record version, runs the work in one transaction through the leader,
 * writes one audit row, and returns a typed result (never a raw row, never a thrown expected
 * error — UI-13). A replay of the same idempotency key is a no-op (UI-91).
 */
import type { Db } from "./open";
import type { PgClient } from "./client";
import { isQuotaExceededError } from "./client";
import { writeOnce, QUOTA_MESSAGE } from "./write";
import { publishChanges, tablesWritten } from "./changes";

export type Role = "owner" | "admin" | "member" | "viewer";
export type ActionCode = "forbidden" | "invalid" | "version_conflict" | "read_only" | "quota_exceeded";

export interface ActionContext {
  role: Role;
  ws: string;
  actorId?: string | null;
}

export type ActionResult<T> =
  | { ok: true; applied: boolean; data: T | null }
  | { ok: false; code: ActionCode; message: string };

export interface ActionSpec<T> {
  /** Audit action name, e.g. "settings.set". */
  name: string;
  idempotencyId: string;
  input?: unknown;
  /** Roles allowed to run this action; defaults to Owner only (v1). */
  allowRoles?: Role[];
  /** Return true if valid, or a plain-language reason string if not. */
  validate?: (input: unknown) => true | string;
  /** Optimistic concurrency: the row must still be at this version. */
  expectVersion?: { table: string; id: string; column?: string; version: number };
  subject?: string;
  run: (tx: PgClient, input: unknown, ctx: ActionContext) => Promise<T>;
}

const MESSAGES: Record<ActionCode, string> = {
  forbidden: "You don't have permission to do that.",
  invalid: "That input isn't valid.",
  version_conflict: "This changed in another tab or on another device. Reload and try again.",
  read_only: "This browser is read-only until it reloads to the newest version.",
  quota_exceeded: QUOTA_MESSAGE,
};

class VersionConflictError extends Error {}

/** SEC-35 (D545): listeners told about every refused (forbidden) action, e.g. the security alerts. */
type DeniedListener = (db: Db, ctx: ActionContext, action: string) => Promise<void>;
const deniedListeners = new Set<DeniedListener>();

/** Registers a denial listener; returns the function that removes it. */
export function onActionDenied(fn: DeniedListener): () => void {
  deniedListeners.add(fn);
  return () => deniedListeners.delete(fn);
}

async function reportDenied(db: Db, ctx: ActionContext, action: string): Promise<void> {
  for (const fn of deniedListeners) {
    try {
      await fn(db, ctx, action);
    } catch {
      // A listener failure never changes the refusal the caller gets.
    }
  }
}

export async function runAction<T>(db: Db, ctx: ActionContext, spec: ActionSpec<T>): Promise<ActionResult<T>> {
  const allow = spec.allowRoles ?? ["owner"];
  if (!allow.includes(ctx.role)) {
    await reportDenied(db, ctx, spec.name);
    return { ok: false, code: "forbidden", message: MESSAGES.forbidden };
  }

  if (spec.validate) {
    const verdict = spec.validate(spec.input);
    if (verdict !== true) {
      return { ok: false, code: "invalid", message: typeof verdict === "string" ? verdict : MESSAGES.invalid };
    }
  }

  if (db.readOnly) return { ok: false, code: "read_only", message: MESSAGES.read_only };

  const written = new Set<string>();
  try {
    const r = await writeOnce(db.raw, spec.idempotencyId, async (raw) => {
      // D400: note the tables this action writes, for the change notice after commit.
      const tx: PgClient = {
        query: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => {
          for (const t of tablesWritten(sql)) written.add(t);
          return raw.query<R>(sql, params);
        },
        exec: (sql: string) => {
          for (const t of tablesWritten(sql)) written.add(t);
          return raw.exec(sql);
        },
        transaction: (fn) => raw.transaction(fn),
        close: () => raw.close(),
      };
      if (spec.expectVersion) {
        const col = spec.expectVersion.column ?? "version";
        const cur = await tx.query<{ v: number }>(
          `select ${col} as v from ${spec.expectVersion.table} where id = $1`,
          [spec.expectVersion.id],
        );
        if (cur.rows.length === 0 || Number(cur.rows[0].v) !== spec.expectVersion.version) {
          throw new VersionConflictError();
        }
      }
      const data = await spec.run(tx, spec.input, ctx);
      // BR-3: one audit row per state change, written by the wrapper itself.
      await tx.query("select audit_append($1, $2, $3, $4, $5, $6::jsonb)", [
        ctx.ws,
        "user",
        ctx.actorId ?? null,
        spec.name,
        spec.subject ?? null,
        "{}",
      ]);
      return data;
    });
    // D400: one notice per committed write (tables + ids, never bodies); a replay wrote nothing.
    if (r.applied) {
      written.delete("audit_log");
      written.delete("idempotency_keys");
      publishChanges({ tables: [...written], ids: spec.subject ? [spec.subject] : [] });
    }
    return { ok: true, applied: r.applied, data: r.result };
  } catch (e) {
    if (e instanceof VersionConflictError) return { ok: false, code: "version_conflict", message: MESSAGES.version_conflict };
    if (isQuotaExceededError(e)) return { ok: false, code: "quota_exceeded", message: MESSAGES.quota_exceeded };
    throw e;
  }
}
