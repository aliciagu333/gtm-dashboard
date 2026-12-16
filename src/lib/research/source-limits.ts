/**
 * Free-source rate limits as settings (BP-25, SCALE.settings, D581). The published maximums are
 * Companies House 600 per 5 minutes (120 a minute) and EDGAR 10 a second (600 a minute); a value
 * above them is refused here and by the database check on source_limits. The host pacer spaces
 * BP-03b's fetches to the founder's (lower) setting and refuses past the daily limit.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export const PUBLISHED_LIMITS: Record<string, { perMinute: number }> = {
  "api.company-information.service.gov.uk": { perMinute: 120 },
  "www.sec.gov": { perMinute: 600 },
  "sec.gov": { perMinute: 600 },
  "efts.sec.gov": { perMinute: 600 },
  "data.sec.gov": { perMinute: 600 },
};
/** The database's ceiling for any other host (_source_limit_max). */
export const OTHER_HOST_MAX_PER_MINUTE = 600;

export interface SourceLimit {
  perMinute: number;
  perDay: number | null;
}

const HOST_RE = /^[a-z0-9.-]+$/;
const normHost = (h: string): string => h.trim().toLowerCase();

export function maxPerMinute(host: string): number {
  return PUBLISHED_LIMITS[normHost(host)]?.perMinute ?? OTHER_HOST_MAX_PER_MINUTE;
}

export async function readSourceLimits(db: Db, ws: string): Promise<Record<string, SourceLimit>> {
  const out: Record<string, SourceLimit> = {};
  for (const [host, p] of Object.entries(PUBLISHED_LIMITS)) out[host] = { perMinute: p.perMinute, perDay: null };
  const r = await db.query<{ host: string; per_minute: number; per_day: number | null }>(
    "select host, per_minute, per_day from source_limits where workspace_id = $1",
    [ws],
  );
  for (const row of r.rows) out[row.host] = { perMinute: Number(row.per_minute), perDay: row.per_day === null ? null : Number(row.per_day) };
  return out;
}

export interface SaveSourceLimitInput {
  host: string;
  perMinute: number;
  perDay?: number | null;
  idempotencyId: string;
}

const isCount = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1;

export type SaveSourceLimitResult = ActionResult<SourceLimit> | { ok: false; code: "above_published_limit"; message: string };

export async function saveSourceLimit(db: Db, ctx: ActionContext, input: SaveSourceLimitInput): Promise<SaveSourceLimitResult> {
  const host = typeof input.host === "string" ? normHost(input.host) : "";
  const perDay = input.perDay ?? null;
  if (isCount(input.perMinute) && HOST_RE.test(host) && input.perMinute > maxPerMinute(host)) {
    return {
      ok: false,
      code: "above_published_limit",
      message: `That is faster than ${host} allows. The most is ${maxPerMinute(host)} a minute.`,
    };
  }
  return runAction(db, ctx, {
    name: "settings.source_limit.set",
    idempotencyId: input.idempotencyId,
    input,
    subject: host || undefined,
    validate: () => {
      if (!HOST_RE.test(host)) return "Enter the source's host, like www.sec.gov.";
      if (!isCount(input.perMinute)) return "Enter a whole number of requests a minute, 1 or more.";
      if (perDay !== null && !isCount(perDay)) return "Enter a whole number of requests a day, 1 or more, or leave it empty.";
      return true;
    },
    run: async (tx) => {
      await tx.query(
        `insert into source_limits (workspace_id, host, per_minute, per_day) values ($1, $2, $3, $4)
         on conflict (workspace_id, host) do update set per_minute = excluded.per_minute, per_day = excluded.per_day, updated_at = now()`,
        [ctx.ws, host, input.perMinute, perDay],
      );
      return { perMinute: input.perMinute, perDay };
    },
  });
}

export interface HostPacer {
  wait(host: string): Promise<"ok" | "refused">;
}

const DAY_MS = 86_400_000;

/** Paces requests per host to the workspace's limits; hosts without a limit are not slowed. */
export async function createHostPacer(
  db: Db,
  ws: string,
  clock: { nowMs: () => number; sleep: (ms: number) => Promise<void> },
): Promise<HostPacer> {
  const limits = await readSourceLimits(db, ws);
  const next = new Map<string, number>();
  const sent = new Map<string, number[]>();
  return {
    async wait(rawHost: string) {
      const host = normHost(rawHost);
      const lim = limits[host];
      if (!lim) return "ok";
      const now = clock.nowMs();
      const recent = (sent.get(host) ?? []).filter((t) => t > now - DAY_MS);
      if (lim.perDay !== null && recent.length >= lim.perDay) {
        sent.set(host, recent);
        return "refused";
      }
      const slot = Math.max(now, next.get(host) ?? now);
      next.set(host, slot + Math.ceil(60_000 / lim.perMinute));
      recent.push(slot);
      sent.set(host, recent);
      if (slot > now) await clock.sleep(slot - now);
      return "ok";
    },
  };
}
