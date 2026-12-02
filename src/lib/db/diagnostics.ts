/**
 * Redacted diagnostics log and the dev-only diagnostics-page gate. Diagnostics never hold
 * bodies or secrets (GC-G4, SEC-44): only a code, an optional correlation id and a small
 * context object the caller is responsible for keeping free of sensitive data.
 */
import type { PgClient } from "./client";

/** The diagnostics page is available everywhere except a production build. */
export function isDiagnosticsEnabled(nodeEnv?: string): boolean {
  return nodeEnv !== "production";
}

export interface DiagnosticEntry {
  code: string;
  correlationId?: string | null;
  context?: Record<string, unknown>;
}

export async function recordDiagnostic(client: PgClient, entry: DiagnosticEntry): Promise<void> {
  await client.query(
    "insert into diagnostics (correlation_id, code, context) values ($1, $2, $3::jsonb)",
    [entry.correlationId ?? null, entry.code, JSON.stringify(entry.context ?? {})],
  );
}

export interface DiagnosticRow {
  at: string;
  correlation_id: string | null;
  code: string;
  context: Record<string, unknown>;
}

export async function readDiagnostics(client: PgClient, limit = 50): Promise<DiagnosticRow[]> {
  const r = await client.query<DiagnosticRow>(
    "select at, correlation_id, code, context from diagnostics order by at desc limit $1",
    [limit],
  );
  return r.rows;
}
