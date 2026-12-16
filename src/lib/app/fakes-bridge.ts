/**
 * Test bridge (client-only). The app uses REAL Google sign-in and Drive on localhost; it only
 * routes through the in-browser fakes when Playwright has set window.__GTM_E2E__ before load
 * (never set in normal use). This keeps the step-2 human sign-in check real while e2e stays
 * deterministic and offline. Honoured only outside a production build (defense in depth).
 */
// The fakes load only when a test asks for them, so they stay out of every page's first load (UI-92).
import type { FakeRequest } from "@/fakes/anthropic";
import type { DriveTransport } from "@/lib/backup/drive";
import type { Transport } from "@/lib/ai/client";

export interface E2EConfig {
  /** BP-10: step 2 done and first value starting (setupAt), what the first-value fakes find, and the founder-day smoke's extra seeds. */
  firstValue?: "three" | "two" | "blocked";
  founderDay?: boolean;
  signin?: "success" | "popup_blocked" | "admin_block" | "partial_scopes";
  email?: string;
  name?: string;
  /** BP-31: the fake userinfo `hd` (Workspace domain) for the signed-in account; absent = personal account. */
  hd?: string;
  /** BP-31: the fake userinfo `email_verified` (default true). */
  emailVerified?: boolean;
  autoSignedIn?: boolean;
  driveQuota?: boolean;
  /** Force the guided "we moved" screen for the DB-115 e2e (never set in normal use). */
  forceMove?: boolean;
  /** BP-27: the sales cycle setup "complete" answers (default 1_3m). */
  cycle?: "lt_1m" | "1_3m" | "3_6m" | "6m_plus";
  /** BP-27 kit and pipeline extras fixtures (src/lib/app/kit-extras-e2e.ts; never set in normal use). */
  seedBp27?: import("./kit-extras-e2e").Bp27Seed;
  /** Seed an open agent question for the ASK.answer e2e (never set in normal use). */
  seedQuestion?: boolean;
  /** BP-03d: seed AI spend (runs = $0.25 yesterday + $0.40 today; spent_two = $2 today; at_cap = $3 today). */
  seedCost?: "runs" | "spent_two" | "at_cap";
  /** BP-03d: seed a scheduled-job heartbeat older than twice its period. */
  seedHeartbeat?: "stale";
  /** BP-03d: how many accounts the test-only bulk-run route requests. */
  bulkAccounts?: number;
  /** BP-03e: what Google answers to "Connect Gmail" (never set in normal use). */
  gmail?: "success" | "partial_scopes" | "admin_block";
  /** BP-03e: start with Gmail already connected to the in-browser fake. */
  gmailConnected?: boolean;
  /** BP-03e: Gmail connected but this tab has no Gmail access yet (as after a reload). */
  gmailTokenMissing?: boolean;
  /** BP-03e: the connected mailbox starts paused (e.g. Google access ended). */
  gmailPaused?: "needs_sign_in" | "admin_blocked" | "scope_missing";
  /** BP-12a: the connected mailbox's ramp position and current daily limit (with gmailConnected). */
  mailbox?: { cleanDays: number; dailyCap: number };
  /** BP-03e: seed one send Gmail never confirmed (the Owner card). */
  seedUnknownSend?: boolean;
  /** BP-03e: the fake Gmail holds a Reply watcher heartbeat label this many minutes old. */
  watcherHeartbeatMinutesAgo?: number;
  /** BP-04b: setup state reached through the real actions ("complete" = steps 2–5 done;
   *  BP-05a "stage_done" = steps up to the sales cycle done, so /setup opens step 0). */
  setup?: "company_done" | "complete" | "stage_done";
  /** BP-04b: the traction answer used by setup "complete". */
  stage?: "pre_seed" | "seed" | "series_a_plus";
  /** BP-04b: whether the first-run agent card was already dismissed. */
  agentCardSeen?: boolean;
  /** BP-04b: an Anthropic key is already saved in the (in-memory) key store. */
  claudeKey?: boolean;
  /** BP-04b: a verified backup already exists. */
  backupVerified?: boolean;
  /** BP-04b: the confirmed product profile's offering kind (BP-04a, D167). */
  offering?: "product" | "services";
  /**
   * BP-05b: Accounts screen fixture seeded after the stage (and step 0, unless "no_step0"):
   * three_segments (3 segments, 40/12/0 accounts), list (Anvil, Birch, Cobalt), list_long (list
   * plus Filler 01..60), preseed_floor / preseed_below (80 / 79 first-touched pre-seed accounts),
   * intl_names (UI-93 name corpus), bulk_2000 (2,000 accounts), no_step0 (stage only),
   * triage (BP-29: Triage 1..4 before approval, Sending 1..2 already in sequence).
   */
  accounts?: "three_segments" | "list" | "list_long" | "preseed_floor" | "preseed_below" | "intl_names" | "bulk_2000" | "no_step0" | "triage";
  /** BP-05b: the Accounts list read throws "accounts read failed (test)" once. */
  failAccountsRead?: boolean;
  /** BP-05a: one researched account (acme.example) with its 10 criterion checks. */
  seedAccount?: boolean;
  /** BP-05a: an open "Same company?" or "Same person?" question. */
  seedDedupe?: "company" | "person";
  /** BP-26: the fake MSAL popup's answer, and Outlook already connected with queued sends. */
  seedBp26?: { outlookMsal?: "ok" | "consent_required" | "admin_approval"; outlookConnected?: { queuedSends?: number } } & import("./followups-e2e").Bp26FollowupSeed;
  /**
   * BP-19: learning fixture. last_week: a change at canary 20% (first_email_length, 3 meetings
   * from 60 accounts vs 1 from 58, Directional) and 2 proposed lessons, the Last week card shown
   * whatever the weekday; rule_prompt: the seed rule "Change segment or angle, not wording".
   */
  learning?: "last_week" | "rule_prompt";
  /** BP-28: proposals (with the fake regression outcome), an applied change and variant counts (src/lib/app/learning-extras.ts). */
  seedBp28?: import("./learning-extras").Bp28Seed;
  /** BP-30 also uses seedAccounts (below): plain accounts for the Enrich button. */
  /** BP-30: tests/e2e/_support.ts injects the test-only fixture vendor (D630). */
  fixtureVendor?: boolean;
  /** BP-23: "Lane Demo" with one person (Mirela Okonkwo-Vance), an opted-out address and two Drive backups. */
  rights?: "seeded";
  /** BP-23: minutes since the last "Sign in with Google" click (step-up, SEC-45). */
  signInAgeMin?: number;
  /** BP-23: every fake Drive call fails. */
  driveDown?: boolean;
  /** BP-23: the IANA zone the app reads instead of the browser's. */
  tz?: string;
  /** BP-32: a shared-workspace team on the fake Drive (src/lib/app/team-e2e.ts). */
  team?: { as?: "owner" | "admin" | "member" | "viewer"; members?: boolean; workspaces?: number };
  /** BP-32: "Who approves sends?" not answered yet (every other e2e starts with "Me"). */
  firstRun?: boolean;
  /** BP-32: plain accounts for the owner picker. */
  seedAccounts?: { count: number };
  /** BP-33: an agency on the fake multi-user Drive (src/lib/app/agency-e2e.ts). */
  agency?: { as?: "admin" | "owner"; clients?: number; signoff?: "active" | "expired"; complianceReviewer?: boolean; month?: boolean };
  /** BP-32/BP-33: one prepared draft for a teammate's queue on Today (src/lib/app/team-drafts-e2e.ts). */
  seedDraft?: import("./team-drafts-e2e").SeedDraftE2E;
  /** BP-33: a sign-off file shared with this address, opened as the signed-in account. */
  guest?: { sharedWith?: string };
  /** BP-14: approved accounts with LinkedIn steps due now (statuses in order), pause, notice, pastes today. */
  seedLinkedIn?: import("./linkedin-e2e").LinkedInSeed;
  /** BP-14: an in-page stand-in for the optional paste extension. */
  fakeExtension?: { installed: boolean; paste?: "inserted" | "not_focused" };
  /** BP-15: replies captured as BP-03e stores them (person, company, text, fake triage intent and draft). */
  seedReplies?: Array<{ person: string; company: string; email: string; text: string; intent?: string; draft?: string; minutesAgo?: number; auto?: boolean }>;
  /** BP-15: "Sort replies with AI" already on (through the real action). */
  aiSorting?: boolean;
  /** BP-15: our step 1 to the first seeded person, for "Show the thread" (needs BP-07's tables). */
  seedThread?: boolean;
  /** BP-06: the account page seed (src/lib/app/account-e2e.ts): "researched" = Acme with cards,
   *  a hypothesis, Jane Lee and Priya Shah; "no_contacts" = no people, no hypothesis; "xss" =
   *  SEC-10 payloads in the company name, a quote and a person name. */
  account?: "researched" | "no_contacts" | "xss";
  /** BP-25 part 2, with account "researched": "two" = the Series A+ buying group has only Jane Lee
   *  and Priya Shah (Wei Chen, user lead, is left out). */
  group?: "two";
  /** BP-25 part 2, with account "researched": counter-evidence searches research logged for Acme. */
  counterSearches?: 0 | 2;
  /** BP-06: the DNS-over-HTTPS fake fails (network), so "Verify again" can't check. */
  dohDown?: boolean;
  /** BP-06: what the recorded contact-finder fake finds (Omar Diaz, or nobody). */
  findMore?: "one" | "none";
  /** BP-07: Acme's draft sequence (src/lib/app/drafts-e2e.ts) with one Unverified fact; needs account. */
  drafts?: "unverified";
  /** BP-11: open setup at this step, with every earlier step done (src/lib/app/bp11-e2e.ts). */
  setupAt?: "first_value" | "inbox" | "health" | "legal";
  /** BP-11: the inbox choice is already made. */
  sendMode?: "manual" | "gmail";
  /** BP-11: a complete legal_identity row exists. */
  legalIdentity?: boolean;
  /** BP-11: accounts, people and sequences (steps at the given statuses; approve = approved). */
  outreach?: E2EOutreachSeed[];
  /** BP-11: this many manual steps were marked sent yesterday, so today's "Any replies?" check is open. */
  manualSentYesterday?: number;
  /** BP-11: the in-browser DNS-over-HTTPS fake's zone for the founder's domain. */
  dns?: "pass" | "two_spf" | "doh_down";
  /** BP-11: what the founder's test email shows (DKIM-Signature present or not). */
  testMessage?: "signed" | "unsigned";
  /** BP-11: the clipboard write rejects (UI-57). */
  clipboard?: "blocked";
  /** BP-08: N accounts waiting for the Owner, each with a ready one-email sequence (src/lib/app/deck-e2e.ts); BP-09: the first `unusual` get a CEO first touch. */
  seedDeck?: { drafts?: number; unusual?: number };
  /** BP-09: accounts that pass the Approve-all bar; complianceUnknown more held back when regulated. */
  seedBulk?: { eligible?: number; complianceUnknown?: number; regulated?: boolean };
  /** BP-09: approved accounts, then the "Keep or redraft for {stage}?" question for each. */
  seedApproved?: { accounts?: number; stageSwitchTo?: string };
  /** BP-09: the deck's approve call fails with this code (UI-16 / CC-31 e2e only). */
  approveFails?: string;
  /** BP-13: manual daily check, health pause, hard bounce and opt-out fixtures (src/lib/app/bp13-e2e.ts). */
  seedBp13?: import("./bp13-e2e").Bp13Seed;
  /** BP-13b: the data-safety drill bridge (window.__GTM_DRILL__) with fakes that outlive a purge. */
  drill?: boolean;
  /** BP-13b drill 2: before opening, the newest Drive backup is re-uploaded as made on this device from an older version. */
  drillNewestBackupFromDevice?: string;
  drillNewestBackupBehindBy?: number;
  /** BP-12b (src/lib/app/bp12b-e2e.ts): this device holds the sending lock (plus a started send
   *  session and a verified backup), or another named device holds it (this one is read-only). */
  sending?: "here" | { holder: string };
  /** BP-12b: that many approved email steps scheduled through the real scheduler. */
  scheduled?: number;
  /** BP-12b: the workspace starts paused by the Owner or by a health stop. */
  paused?: "owner" | "health";
  /** BP-12b: open on the send confirmation (with Undo) of the first approved sequence. */
  confirmation?: boolean;
  /** BP-12b: the in-browser Drive fake is unreachable (same as driveDown). */
  drive?: "down";
  /** BP-12b (BP-09b): the operator flag (status.json) says sending is off. */
  operatorStatus?: "off";
}

/** BP-11 e2e outreach fixture (the shapes mirror tests/support/outreach.ts). */
export interface E2EOutreachSeed {
  company?: string;
  people?: Array<{ name?: string; email?: string; region?: string; /** BP-12b: the person's IANA zone (people.time_zone). */ timeZone?: string }>;
  steps?: Array<{ status?: string; subject?: string; body?: string; dayOffset?: number }>;
  approve?: boolean;

}

// The reader and the drills' clock live in ./e2e-config (first load); re-exported for older callers.
export { applyDrillClock, readE2EConfig } from "./e2e-config";

export async function fakeSignInResponse(scenario?: string): Promise<unknown> {
  const { handle } = await import("@/fakes/signin");
  return handle({ op: "requestAccessToken", scenario });
}

/** An in-browser Drive appDataFolder that stores the real backup bytes for round-trip tests. */
export function fakeDriveTransport(opts: { quota?: boolean; down?: boolean } = {}): DriveTransport {
  const files = new Map<string, { name: string; bytes: Uint8Array }>();
  let seq = 0;
  return (req: Record<string, unknown>) => {
    // BP-23: driveDown makes every call fail as a network error would.
    if (opts.down) return { error: { code: 503, message: "backend error" } };
    switch (req.op) {
      case "files.create":
        if (opts.quota) return { error: { code: 403, errors: [{ reason: "storageQuotaExceeded", domain: "global" }] } };
        {
          const id = `drv_${++seq}`;
          files.set(id, { name: String(req.name ?? `${id}.enc`), bytes: req.bytes as Uint8Array });
          return { id, name: req.name };
        }
      case "files.update": {
        const f = files.get(req.fileId as string);
        if (!f) return { error: { code: 404, message: "not found" } };
        files.set(req.fileId as string, { name: f.name, bytes: req.bytes as Uint8Array });
        return { id: req.fileId };
      }
      case "files.get": {
        const f = files.get(req.fileId as string);
        return f ? { data: f.bytes } : { error: { code: 404, message: "not found" } };
      }
      case "files.list":
        return { files: [...files.entries()].map(([id, f]) => ({ id, name: f.name })) };
      case "files.delete":
        files.delete(req.fileId as string);
        return {};
      default:
        return { error: { code: 400, message: "unknown op" } };
    }
  };
}

/** An in-browser Anthropic transport for e2e: no network, no real key (uses the recorded fake). */
export function fakeAnthropicTransport(): Transport {
  return async ({ body }) => {
    const { handle } = await import("@/fakes/anthropic");
    const resp = handle(body as FakeRequest) as Record<string, unknown>;
    const status = typeof resp.http_status === "number" ? resp.http_status : 200;
    return { status, headers: {}, body: resp };
  };
}
