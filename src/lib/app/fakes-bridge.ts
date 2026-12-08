/**
 * Test bridge (client-only). The app uses REAL Google sign-in and Drive on localhost; it only
 * routes through the in-browser fakes when Playwright has set window.__GTM_E2E__ before load
 * (never set in normal use). This keeps the step-2 human sign-in check real while e2e stays
 * deterministic and offline. Honoured only outside a production build (defense in depth).
 */
import { handle as fakeSignin } from "@/fakes/signin";
import { handle as fakeAnthropic, type FakeRequest } from "@/fakes/anthropic";
import type { DriveTransport } from "@/lib/backup/drive";
import type { Transport } from "@/lib/ai/client";

export interface E2EConfig {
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
  /** BP-30: plain accounts (Team Account 1..n) for the Enrich button. */
  seedAccounts?: { count: number };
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
}

export function readE2EConfig(appEnv: string | undefined): E2EConfig | null {
  if (typeof window === "undefined") return null;
  if (appEnv === "production") return null;
  const c = (window as unknown as { __GTM_E2E__?: unknown }).__GTM_E2E__;
  return c && typeof c === "object" ? (c as E2EConfig) : null;
}

export function fakeSignInResponse(scenario?: string): unknown {
  return fakeSignin({ op: "requestAccessToken", scenario });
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
    const resp = fakeAnthropic(body as FakeRequest) as Record<string, unknown>;
    const status = typeof resp.http_status === "number" ? resp.http_status : 200;
    return { status, headers: {}, body: resp };
  };
}
