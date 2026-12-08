// BP-14 test helpers: a LinkedIn step on an approved account (BP-05a accounts and people, BP-07
// sequences, steps and bodies, BP-09 approval), recorders for the clipboard and window.open, and a
// loader for the extension's plain-JS modules. Column names follow DATA_MODEL §3b/§3c. A builder
// may widen these helpers (D145), never an assertion.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./helpers";
import type { Db } from "./db";

export const T0 = Date.parse("2026-12-10T15:00:00Z");
export const DAY_START = Date.parse("2026-12-10T00:00:00Z");
export const MESSAGE = "Hi Dana, I emailed about support onboarding last week and would like to connect.";
export const PROFILE = "https://www.linkedin.com/in/dana-reyes/";

export const ownerCtx = (ws: string) => ({ role: "owner" as const, ws, actorId: null });

let seq = 0;
export const idem = (label: string) => `${label}-${++seq}`;

export async function wsOf(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}

export interface SeededLinkedIn {
  ws: string;
  accountId: string;
  personId: string;
  sequenceId: string;
  /** LinkedIn steps, in step order. */
  liSteps: string[];
  /** Email steps of the same account, in step order. */
  emailSteps: string[];
  email: string;
}

/** An approved account with one person, LinkedIn steps (status `liStatus`, due now) and email
 * steps (scheduled), each with an approved body. */
export async function seedLinkedIn(
  db: Db,
  opts: {
    domain?: string;
    name?: string;
    linkedinUrl?: string | null;
    linkedinOrigin?: "founder_entered" | "public_page_link" | null;
    liSteps?: number;
    emailSteps?: number;
    liStatus?: "approved" | "to_paste" | "pasted" | "marked_sent";
    accountStatus?: string;
    text?: string;
  } = {},
): Promise<SeededLinkedIn> {
  const ws = await wsOf(db);
  const domain = opts.domain ?? "brightwell.example.com";
  const email = `dana@${domain}`;
  // D495 (widened per D145, as tests/support/drafting.ts does): accounts start in universe with a
  // name (BP-05a's guard); the wanted status is state setup, written with triggers off.
  const accountId = (
    await db.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $3) returning id", [
      ws,
      domain,
      domain.split(".")[0],
    ])
  ).rows[0].id;
  await setAccountStatus(db, accountId, opts.accountStatus ?? "approved");
  // D495: people_ws_linkedin is unique per workspace, so a second seeded person gets their own profile.
  const ownProfile = `https://www.linkedin.com/in/${(opts.name ?? "Dana Reyes").toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${domain.split(".")[0]}/`;
  const url = opts.linkedinUrl === undefined ? (domain === "brightwell.example.com" ? PROFILE : ownProfile) : opts.linkedinUrl;
  const origin = opts.linkedinOrigin === undefined ? (url ? "founder_entered" : null) : opts.linkedinOrigin;
  const personId = (
    await db.query<{ id: string }>(
      "insert into people (workspace_id, account_id, name, title, email, email_status, linkedin_url, linkedin_url_origin) values ($1, $2, $3, 'Head of Support', $4, 'valid', $5, $6) returning id",
      [ws, accountId, opts.name ?? "Dana Reyes", email, url, origin],
    )
  ).rows[0].id;
  const sequenceId = (
    await db.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'active') returning id", [ws, accountId])
  ).rows[0].id;
  const liSteps: string[] = [];
  const emailSteps: string[] = [];
  let stepNo = 0;
  const addStep = async (channel: string, status: string, offset: number, body: string) => {
    stepNo++;
    const id = (
      await db.query<{ id: string }>(
        "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, scheduled_for, idempotency_key) values ($1, $2, $3, $4, $5, $6, $7, to_timestamp($8 / 1000.0), $9) returning id",
        [ws, sequenceId, personId, stepNo, offset, channel, status, T0 + offset * 86_400_000, `li-seed-${sequenceId}-${stepNo}`],
      )
    ).rows[0].id;
    await db.query("insert into message_bodies (workspace_id, step_id, subject, body, author) values ($1, $2, $3, $4, 'agent')", [
      ws,
      id,
      channel === "email" ? "Support onboarding" : "", // BP-07: subject not null, '' for LinkedIn (D495)
      body,
    ]);
    return id;
  };
  for (let i = 0; i < (opts.liSteps ?? 1); i++) liSteps.push(await addStep("linkedin_message", opts.liStatus ?? "approved", i * 7, opts.text ?? MESSAGE));
  for (let i = 0; i < (opts.emailSteps ?? 2); i++) emailSteps.push(await addStep("email", "scheduled", 2 + i * 4, "Hi Dana,\n\nA short note.\n\nBest,\nAvery"));
  return { ws, accountId, personId, sequenceId, liSteps, emailSteps, email };
}

/** Account status as state setup (triggers off for this write only, like tests/support/accounts.ts). */
export async function setAccountStatus(db: Db, accountId: string, status: string): Promise<void> {
  if (status === "universe") return;
  await db.raw.query("set session_replication_role = replica");
  try {
    await db.raw.query("update accounts set status = $2 where id = $1", [accountId, status]);
  } finally {
    await db.raw.query("set session_replication_role = origin");
  }
}

export async function stepStatus(db: Db, stepId: string): Promise<string> {
  return (await db.query<{ status: string }>("select status from sequence_steps where id = $1", [stepId])).rows[0].status;
}

export async function accountStatus(db: Db, accountId: string): Promise<string> {
  return (await db.query<{ status: string }>("select status from accounts where id = $1", [accountId])).rows[0].status;
}

export async function liActions(db: Db, stepId?: string) {
  const r = await db.query<Record<string, unknown>>(
    stepId ? "select * from linkedin_actions where step_id = $1 order by created_at" : "select * from linkedin_actions order by created_at",
    stepId ? [stepId] : [],
  );
  return r.rows;
}

export async function auditCount(db: Db): Promise<number> {
  return (await db.query<{ n: number }>("select count(*)::int as n from audit_log")).rows[0].n;
}

/** The v1 Owner's user_settings row (BP-04b, D174). */
export async function settingsRow(db: Db) {
  return (await db.query<Record<string, unknown>>("select * from user_settings limit 1")).rows[0];
}

// ---- browser stand-ins (the real ones are exercised in tests/e2e/bp-14-*.spec.ts) ----

export type RecEvent = { kind: "clipboard" | "open"; args: unknown[] };

/** A clipboard and window.open that record their order. `clipboard: "denied"` rejects like a
 * browser without permission; `popup: "blocked"` returns null like a pop-up blocker. */
export function browserRecorder(opts: { clipboard?: "ok" | "denied" | "missing"; popup?: "ok" | "blocked" } = {}) {
  const events: RecEvent[] = [];
  const clipboard =
    opts.clipboard === "missing"
      ? undefined
      : {
          async writeText(t: string) {
            if (opts.clipboard === "denied") {
              const e = new Error("Write permission denied.");
              e.name = "NotAllowedError";
              throw e;
            }
            await Promise.resolve();
            events.push({ kind: "clipboard", args: [t] });
          },
        };
  const open = (url: string, target: string, features: string) => {
    events.push({ kind: "open", args: [url, target, features] });
    return opts.popup === "blocked" ? null : ({ closed: false } as unknown);
  };
  return { events, clipboard, open };
}

// ---- the extension (plain JS so Chrome loads it unpacked with no build step) ----

export const EXT_DIR = path.join(ROOT, "extension");

/** Imports an extension module by path; plain JS has no types, so callers state the shape. */
export async function loadExtensionModule<T>(file: string): Promise<T> {
  return (await import(/* @vite-ignore */ pathToFileURL(path.join(EXT_DIR, file)).href)) as T;
}

export interface BackgroundDeps {
  /** chrome.storage.local stand-in. */
  storage: { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> };
  /** Exact origins the app is served from (externally_connectable matches). */
  appOrigins: string[];
  /** Runs the fill in the active tab (chrome.scripting.executeScript under activeTab). */
  inject: (tab: { id: number; url: string }, text: string) => Promise<{ inserted: boolean; reason?: string }>;
  setBadge: (text: string, tabId?: number) => void;
  /** Clock for the pending message's expiry (defaults to Date.now). */
  now?: () => number;
}

export interface Background {
  onMessageExternal(msg: unknown, sender: { origin?: string; url?: string; id?: string }): Promise<unknown>;
  /** The toolbar icon or the shortcut, in the LinkedIn tab. */
  onPaste(tab: { id: number; url: string }): Promise<{ inserted: boolean; reason?: string }>;
}

export function memoryStorage() {
  const data: Record<string, unknown> = {};
  return {
    data,
    async get(key: string) {
      return key in data ? { [key]: structuredClone(data[key]) } : {};
    },
    async set(items: Record<string, unknown>) {
      Object.assign(data, structuredClone(items));
    },
  };
}

export const APP_ORIGIN = "https://gtm-dashboard.pages.dev";
export const LI_TAB = { id: 7, url: "https://www.linkedin.com/in/dana-reyes/" };
