/**
 * North-star tile (F-S7-09): qualified meetings held per accounts contacted (commitments at
 * pre-seed), then deals. Never a rate without its count; "View as table" lists the same values
 * (UI-74). The target and the account count are the founder's settings (NORTH.settings).
 */
import type { PgClient } from "../db/client";
import type { Db } from "../db/open";
import type { CompanyStage } from "../contracts/stage-config";
import type { StoredEvent } from "../contracts/events";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { countOf, posteriorSummary } from "./stats";
import { countsForMessageQuality } from "./guardrails";

type Reader = Pick<PgClient, "query">;

export interface NorthStar {
  label: string;
  numerator: number;
  denominator: number;
  /** "3 of 60 accounts · likely …" — always with the count. */
  text: string;
  target: number | null;
  accountCount: number | null;
  deals: number;
  rows: Array<{ measure: string; value: string }>;
}

export async function northStarSettings(db: Reader, ws: string): Promise<{ target: number | null; accountCount: number | null }> {
  const r = await db.query<{ north_target: string | null; north_accounts: number | null }>(
    "select north_target::text as north_target, north_accounts from learning_settings where workspace_id = $1",
    [ws],
  );
  const row = r.rows[0];
  return { target: row?.north_target != null ? Number(row.north_target) : null, accountCount: row?.north_accounts ?? null };
}

/** Accounts that got a first touch (BP-12b records it as the in_sequence status move). */
export async function accountsContacted(db: Reader, ws: string): Promise<number> {
  const r = await db.query<{ n: number }>(
    `select count(distinct h.account_id)::int as n from account_status_history h
      where h.workspace_id = $1 and h."to" = 'in_sequence'`,
    [ws],
  );
  return Number(r.rows[0]?.n ?? 0);
}

export function computeNorthStar(input: {
  stage: CompanyStage;
  contacted: number;
  events: readonly Pick<StoredEvent, "type" | "data" | "accountId">[];
  target: number | null;
  accountCount: number | null;
  locale?: string;
}): NorthStar {
  const locale = input.locale ?? "en-US";
  const quality = input.events.filter((e) => countsForMessageQuality(e));
  const accountsWith = (pred: (e: (typeof quality)[number]) => boolean) =>
    new Set(quality.filter(pred).map((e) => e.accountId ?? "")).size;
  const preSeed = input.stage === "pre_seed";
  const numerator = preSeed
    ? accountsWith((e) => e.type === "commitment" && Number(e.data.rung ?? 0) >= 2)
    : accountsWith((e) => e.type === "qualified" || (e.type === "meeting" && e.data.status === "held" && e.data.qualified === true));
  const deals = accountsWith((e) => e.type === "won");
  const label = preSeed ? "Commitments per accounts contacted" : "Qualified meetings held per accounts contacted";
  const s = posteriorSummary({ trials: input.contacted, events: numerator, locale });
  const noun = preSeed ? "commitments" : "qualified meetings";
  const text = `${countOf(numerator, input.contacted, locale)} accounts · ${s.display.text.split(" · ").slice(1).join(" · ") || s.display.text}`;
  return {
    label,
    numerator,
    denominator: input.contacted,
    text,
    target: input.target,
    accountCount: input.accountCount,
    deals,
    rows: [
      { measure: "Accounts contacted", value: new Intl.NumberFormat(locale).format(input.contacted) },
      { measure: preSeed ? "Accounts with a commitment (rung 2+)" : "Accounts with a qualified meeting held", value: new Intl.NumberFormat(locale).format(numerator) },
      { measure: `Rate (${noun})`, value: s.display.text },
      { measure: "Deals won", value: new Intl.NumberFormat(locale).format(deals) },
      { measure: "Target", value: input.target != null ? new Intl.NumberFormat(locale).format(input.target) : "Not set" },
    ],
  };
}

/** NORTH.settings: target (qualified meetings or commitments) and the account count to reach it. */
export async function saveNorthStarSettings(
  db: Db,
  ctx: ActionContext,
  input: { target: number | null; accountCount: number | null; idempotencyId: string },
): Promise<ActionResult<null>> {
  return runAction(db, ctx, {
    name: "north.settings",
    idempotencyId: input.idempotencyId,
    input,
    validate: (i) => {
      const x = i as { target: unknown; accountCount: unknown };
      const ok = (v: unknown, int: boolean) => v === null || (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 100_000 && (!int || Number.isInteger(v)));
      return ok(x.target, false) && ok(x.accountCount, true) ? true : "Use a number above 0, or leave it empty.";
    },
    run: async (tx) => {
      await tx.query(
        `insert into learning_settings (workspace_id, north_target, north_accounts) values ($1, $2, $3)
         on conflict (workspace_id) do update set north_target = excluded.north_target, north_accounts = excluded.north_accounts`,
        [ctx.ws, input.target, input.accountCount],
      );
      return null;
    },
  });
}
