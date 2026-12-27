"use client";

/**
 * App shell (BP-02). Signs the founder in with Google, keeps the token in memory, initialises
 * the browser database and the backup manager, and renders the shell: left rail (Today ·
 * Accounts · Meetings · Settings), workspace name + role badge, backup-status chip, user
 * actions (Activity, Sign out), the Today skeleton, a bottom tab bar under 860 px, and the
 * guided "we moved" screen when the address is wrong (DB-115). The "Where your data lives"
 * trust page keeps its BP-01b controls. In-browser fakes are used only when Playwright set
 * window.__GTM_E2E__ (real Google on localhost otherwise).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { nowMs } from "@/lib/clock";
import { SIGNIN_SCOPES, SIGNIN_REQUEST_SCOPES } from "@/lib/auth/scopes";
import { ConfirmGoogle } from "./ConfirmGoogle";
import { isRealClientId, loadGisScript, requestGoogleToken } from "@/lib/auth/gis";
import { forgetSignIn, readRememberedSignIn, rememberSignIn } from "@/lib/auth/remembered";
import { browserTokenChannel, SharedToken } from "@/lib/auth/token-channel";
import type { GoogleToken } from "@/lib/auth/token";
import type { BackupManager } from "@/lib/backup/manager";
import type { BackupVersion } from "@/lib/app/versions-view";
import type { DriveTransport } from "@/lib/backup/drive";
import type { ChipStatus } from "@/lib/backup/chip";
import type { Db } from "@/lib/db/open";
import type { DefaultsEdit } from "@/lib/stage/validate";
import { readE2EConfig, applyDrillClock } from "@/lib/app/e2e-config";
import type { E2EConfig } from "@/lib/app/fakes-bridge";
import type { LaunchNotesView } from "./LaunchNotes";
import { StatusChip } from "./StatusChip";
import { Rail } from "./ds/Rail";
import { TabBar } from "./ds/TabBar";
import { StatusLine } from "./ds/StatusLine";
import { SaveFailed } from "./ds/SaveFailed";
import { NameText } from "./ds/NameText";
import type { CostView } from "./ds/CostPanel";
import type { BulkEstimateView } from "./ds/BulkEstimate";
import type { KeyStore, KvBackend } from "@/lib/ai/keystore";
import type { FirstValueApi } from "@/lib/app/first-value-view";
import type { MeetingsDeps } from "@/lib/app/meetings-view";
import dynamic from "next/dynamic";
import type { SendingController, SendingState } from "@/lib/app/sending";
import type { TodayView } from "@/lib/app/stage-view";
import type { ActiveConfig } from "@/lib/stage/config";
import type { BlockerId } from "@/lib/setup/blockers";
import type { AccountsInitial } from "@/lib/app/accounts-initial";
import { term } from "@/lib/ui/terms";
import { BlockersPanel } from "./today/BlockersPanel";
import type { BasicsHandlers, SaveOutcome } from "./settings/BasicsPanel";
import type { GoogleIdentity } from "@/lib/auth/domain";
import type { SignInOutcome } from "./settings/SignInPanel";
import type { NotifPrefsView } from "./settings/NotificationsPanel";
import type { EnrichDeps } from "@/lib/enrich/actions";
import type { NotifType, TypePrefs } from "@/lib/notify/prefs";
import type { RightsApi } from "@/lib/app/rights-view";
import type { SetupApi, SetupView } from "@/lib/app/setup-types";
import type { ActionContext } from "@/lib/db/action";
import type { TeamWorkspace } from "./team/TeamSwitcher";
import type { Teammate } from "./team/OwnerPicker";
import { TEAM_SECTIONS, type TeamSection } from "./team/sections";
import type { AgencyEnv } from "@/lib/app/agency-e2e";
import type { DedupeQuestion } from "./ds/DedupeQuestions";
import { sampleEntry, enterSampleSession, reloadForSample, setActiveSampleDb, takeSampleClear, type SampleEntry } from "@/lib/sample/browser";
import { setAppMode } from "@/lib/auth/mode";
import { CMDK_EVENT } from "@/lib/cmdk/event";
import type { ManualApi, ManualView } from "@/lib/app/manual-view";
import type { BookingSettingsView, MeetingsToCheck, AccountMeetingLine } from "@/lib/app/booking-view";

// Contracts wave (D203): home prompts register their real modules; the rest stay fail-closed.
// Loaded when the app starts, not in the first-load bundle (UI-92, D211): every provider read
// before it registers gets the fail-closed default, and none is read before the database opens.
const providersReal = () =>
  import("@/lib/contracts/providers-real").then((m) => {
    m.registerRealProviders();
    return m;
  });

type Phase = "loading" | "signed_out" | "sample" | "connected";

export interface OpenQuestion {
  id: string;
  question: string;
  options: { id: string; label: string }[];
}

// Settings -> Sending pulls the mail library (Reply watcher script, consent rules), so it loads on
// demand and stays out of the first-load bundle (UI-92 performance budget).
// BP-24 extras load on their own so first-load JS stays inside the 200 KB budget.
// BP-26 part 2: follow-up panels, loaded only when shown (UI-92).
// D227: shown only on demand, so they load when first shown (keeps first-load JS under the UI-92 budget).
const SignIn = dynamic(() => import("./SignIn").then((m) => m.SignIn), { ssr: false });
const ActivityLog = dynamic(() => import("./ds/ActivityLog").then((m) => m.ActivityLog), { ssr: false });
const AgentCard = dynamic(() => import("./today/AgentCard").then((m) => m.AgentCard), { ssr: false });
const FollowUps = dynamic(() => import("./followups/FollowUps").then((m) => m.FollowUps), { ssr: false });
const SampleBanner = dynamic(() => import("./extras/SampleBanner").then((m) => m.SampleBanner), { ssr: false });
const CommandMenu = dynamic(() => import("./extras/CommandMenu").then((m) => m.CommandMenu), { ssr: false });
const GuidePanel = dynamic(() => import("./extras/TodayExtras").then((m) => m.GuidePanel), { ssr: false });
const TipCard = dynamic(() => import("./extras/TodayExtras").then((m) => m.TipCard), { ssr: false });
const ReviewHelpers = dynamic(() => import("./extras/TodayExtras").then((m) => m.ReviewHelpers), { ssr: false });
// Not on Today's first load (UI-92 home budget): loaded when their page or panel shows.
const MoveScreen = dynamic(() => import("./ds/MoveScreen").then((m) => m.MoveScreen), { ssr: false });
const SettingsPage = dynamic(() => import("./GtmPages").then((m) => m.SettingsPage), { ssr: false });
const DataPage = dynamic(() => import("./GtmPages").then((m) => m.DataPage), { ssr: false });
const LinkedInPage = dynamic(() => import("./GtmPages").then((m) => m.LinkedInPage), { ssr: false });
const MeetingsPage = dynamic(() => import("./GtmPages").then((m) => m.MeetingsPage), { ssr: false });
const AccountsPage = dynamic(() => import("./GtmPages").then((m) => m.AccountsPage), { ssr: false });
const SignoffPage = dynamic(() => import("./GtmPages").then((m) => m.SignoffPage), { ssr: false });
const AgencyPage = dynamic(() => import("./GtmPages").then((m) => m.AgencyPage), { ssr: false });
const RepliesPage = dynamic(() => import("./GtmPages").then((m) => m.RepliesPage), { ssr: false });
const BulkPage = dynamic(() => import("./GtmPages").then((m) => m.BulkPage), { ssr: false });
const SetupPage = dynamic(() => import("./GtmPages").then((m) => m.SetupPage), { ssr: false });
const UnconfirmedSendCard = dynamic(() => import("./ds/SendingPanel").then((m) => m.UnconfirmedSendCard), { ssr: false });
// BP-09b "Report a problem" (HELP.report): the dialog and the report library load on demand.
// BP-05b: Accounts loads on demand, so other routes never carry it (UI-92).
// BP-14: the LinkedIn helper (list, Today cell, Settings → LinkedIn), loaded on demand (UI-92).
const LinkedInCell = dynamic(() => import("./linkedin/LinkedInCell").then((m) => m.LinkedInCell), { ssr: false });
// UI-92: panels that only show on Settings, Data or after launch load on demand.
const LaunchNotes = dynamic(() => import("./LaunchNotes").then((m) => m.LaunchNotes), { ssr: false });
// BP-19: the Last week card (Today) and Settings -> North star load on demand (UI-92).
const LastWeekCard = dynamic(() => import("./learning/LastWeekCard").then((m) => m.LastWeekCard), { ssr: false });
const ReportProblem = dynamic(() => import("./ds/ReportProblem").then((m) => m.ReportProblem), { ssr: false });
// The setup wizard (BP-04a/04b) and Settings -> Basics (BP-04b) show on their own pages only, so
// they load on demand and stay out of Today's first-load bundle (UI-92, D358).
// BP-12b send controls load on demand (UI-92).
const SendControls = dynamic(() => import("./send/SendControls").then((m) => m.SendControls), { ssr: false });
const ManualToday = dynamic(() => import("./today/ManualToday").then((m) => m.ManualToday), { ssr: false });
// BP-15: replies on Today and "Sort replies with AI" in Settings load on demand (UI-92).
const RepliesSection = dynamic(() => import("./replies/RepliesSection").then((m) => m.RepliesSection), { ssr: false });
// BP-16 booking screens load on demand (UI-92).
const MeetingsToCheckPanel = dynamic(() => import("./booking/BookingPanels").then((m) => m.MeetingsToCheckPanel), { ssr: false });
// BP-08: the review deck and keyboard settings load on demand (UI-92 first-load budget).
const Next24hCell = dynamic(() => import("./today/Next24hCell").then((m) => m.Next24hCell), { ssr: false });
const NeedsYou = dynamic(() => import("./today/NeedsYou").then((m) => m.NeedsYou), { ssr: false });
// D243: Today's header (date, stage chip, goal meter) loads with the other Today panels.
const TodayHeader = dynamic(() => import("./today/TodayHeader").then((m) => m.TodayHeader), { ssr: false });
const StageQuestions = dynamic(() => import("./approval/StageQuestions").then((m) => m.StageQuestions), { ssr: false });
const NotificationsList = dynamic(() => import("./approval/NotificationsList").then((m) => m.NotificationsList), { ssr: false });
const TodayAsks = dynamic(() => import("./today/TodayAsks").then((m) => m.TodayAsks), { ssr: false });
const FirstValue = dynamic(() => import("./setup/FirstValue").then((m) => m.FirstValue), { ssr: false });
// BP-32/BP-33: a teammate's queue in place of the Owner's deck (only the Owner approves sends).
const TeamDrafts = dynamic(() => import("./team/TeamDrafts").then((m) => m.TeamDrafts), { ssr: false });
const ReviewDeck = dynamic(() => import("./queue/ReviewDeck").then((m) => m.ReviewDeck), { ssr: false });
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "development build";

const APP_ENV = process.env.NEXT_PUBLIC_APP_ENV;
const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID ?? "";
// BP-26: the Microsoft Entra app (client) id for Outlook; empty = Outlook not set up on this site.
const MS_CLIENT_ID = process.env.NEXT_PUBLIC_MS_CLIENT_ID ?? "";
const ROLE_WORD = { owner: "Owner", admin: "Admin", member: "Member", viewer: "Viewer" } as const;
const WORKSPACE = "Lane"; // v1: one founder/workspace (D118)
const sleepMs = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const ZONE = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
const DEVICE_ID = "this-device";
/** Reply check cadence while Settings is open (GC-J1: healthy needs a good check < 5 min old). */
const TICK_MS = 60_000;
/** BP-13b (D218): time between post-restore re-checks (one Gmail search each) while sending is held. */
const HOLD_RETRY_MS = 5_000;
const liveToken = (t: GoogleToken | null): boolean => !!t && t.expiresAtMs > nowMs();
/** This device's recordings, and its safety copies of the database (D274). */
const deviceFiles = async () => (await import("@/lib/meetings/private-files")).devicePrivateFiles().catch(() => null);
async function clearSafetyCopies(): Promise<void> {
  const [{ createSafetyCopies }, { idbSafetyStore }] = await Promise.all([import("@/lib/db/safety-copy"), import("@/lib/db/safety-copy-idb")]);
  await createSafetyCopies(idbSafetyStore(), { nowMs }).clear();
}


/**
 * Loads the learning code before data-storage="ready" (BP-19). Only the engine modules and the
 * Today card: preloading the Accounts or Settings panels alongside their own dynamic screen left
 * WebKit never finishing storage opening in CI.
 */
async function preloadLearning(page: string): Promise<void> {
  // The provider registry too: runLearningOnOpen reads events through it after ready, and a
  // reload right after ready must not cancel its download (D219).
  const parts: Promise<unknown>[] = [import("@/lib/security/alerts"), import("@/lib/learning/weekly"), import("@/lib/stage/config"), import("@/lib/contracts/providers")];
  // D225: the review deck's code too, so it does not appear late and push the Last week card down.
  if (page === "home") parts.push(import("./learning/LastWeekCard"), import("@/lib/app/learning-view"), import("./queue/ReviewDeck"));
  await Promise.all(parts);
}

let alertsInstalled = false;

/** Once per open: the SEC-35 alerts hook and the weekly learning job (keyed by week). */
async function runLearningOnOpen(db: Db, ws: string): Promise<void> {
  try {
    if (!alertsInstalled) {
      (await import("@/lib/security/alerts")).installSecurityAlerts(db);
      alertsInstalled = true;
    }
    // Nothing to learn from yet (no events, no change at canary size): skip without writing, so
    // opening the app on a fresh workspace changes nothing (D542 still runs it once a week after).
    const { provider } = await import("@/lib/contracts/providers");
    const events = await provider("events-append").list(ws).catch(() => []);
    const running = await db.query("select 1 from learning_canaries where workspace_id = $1 and status = 'running' limit 1", [ws]);
    if (events.length === 0 && running.rows.length === 0) return;
    const [{ runWeeklyLearning }, { readCurrentStage }] = await Promise.all([import("@/lib/learning/weekly"), import("@/lib/stage/config")]);
    const stage = await readCurrentStage(db, ws);
    if (stage) await runWeeklyLearning(db, ws, { nowMs: nowMs(), tz: ZONE, stage });
  } catch {
    // The weekly job runs again at the next open; the app never waits on it.
  }
}

type PageName = "home" | "data" | "settings" | "bulk" | "setup" | "accounts" | "account" | "meetings" | "agency" | "billing" | "signoff" | "linkedin" | "replies";

/**
 * BP-24: every page gets the "Sample data" banner while the sample is open (D571) and the ⌘K
 * menu and "?" sheet (D572), around the page itself.
 */
export function GtmApp({ page, accountId = null, loading }: { page: PageName; accountId?: string | null; loading?: ReactNode }) {
  const [entry, setEntry] = useState<SampleEntry | null>(null);
  // The menu lists only what this seat's role may do (BP-24); the page reports its seat (BP-32).
  const [role, setRole] = useState<ActionContext["role"]>("owner");
  useEffect(() => {
    setEntry(sampleEntry());
  }, []);
  return (
    <>
      {entry ? <SampleBanner entry={entry} /> : null}
      <CommandMenu
        role={role}
        mode={entry ? "sample" : "connected"}
        buttonless
      />
      <SaveFailed />
      <GtmAppPage page={page} accountId={accountId} sample={entry} onRole={setRole} loading={loading} />
    </>
  );
}

/** The Search button in an app bar: opens the one command menu the wrapper mounts. */
function SearchButton() {
  return (
    <button type="button" className="btn" data-contract="CMDK.open" onClick={() => window.dispatchEvent(new Event(CMDK_EVENT))}>
      Search
    </button>
  );
}

function GtmAppPage({ page, accountId = null, sample, onRole, loading }: { page: PageName; accountId?: string | null; sample: SampleEntry | null; onRole: (role: ActionContext["role"]) => void; loading?: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [email, setEmail] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adminGuide, setAdminGuide] = useState(false);
  const [chip, setChip] = useState<ChipStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // BP-13b: what the app found when it opened (restore, post-restore hold, backup problem, Google paused).
  const [launchNotes, setLaunchNotes] = useState<LaunchNotesView | null>(null);
  const [versions, setVersions] = useState<BackupVersion[] | null>(null);
  const [deleteText, setDeleteText] = useState("");
  const [deviceDeleteOpen, setDeviceDeleteOpen] = useState(false);
  // BP-23: Your data (export, workspace delete, per-person requests) and Settings -> Notifications.
  const [rights, setRights] = useState<RightsApi | null>(null);
  const [notif, setNotif] = useState<NotifPrefsView | null>(null);
  const [typePrefs, setTypePrefs] = useState<TypePrefs | null>(null);
  const [purgeLine, setPurgeLine] = useState<string | null>(null);
  // BP-30: data vendors (none in production) with keys in the local key store, and the Settings section shown alone.
  const [enrichDeps, setEnrichDeps] = useState<EnrichDeps | null>(null);
  const [laterSection, setLaterSection] = useState<"data-sources" | "meetings" | null>(null);
  const [wsDeleted, setWsDeleted] = useState(false);
  const [ready, setReady] = useState(false);
  const [replyCount, setReplyCount] = useState(0);
  const [showActivity, setShowActivity] = useState(false);
  const [moved, setMoved] = useState(false);
  const [permanentOrigin, setPermanentOrigin] = useState("");

  // Settings -> AI (BP-03a).
  const [keyMasked, setKeyMasked] = useState<string | null>(null);
  const [keyStatus, setKeyStatus] = useState<string | null>(null);
  const [keyHelp, setKeyHelp] = useState(false);
  const [keyInput, setKeyInput] = useState("");
  const keyTesting = useRef(false);
  const [question, setQuestion] = useState<OpenQuestion | null>(null);
  const [askStatus, setAskStatus] = useState<string | null>(null);

  // Settings -> Cost and the test-only bulk-run route (BP-03d).
  const [costView, setCostView] = useState<CostView | null>(null);
  const [capInput, setCapInput] = useState("");
  const [capError, setCapError] = useState<string | null>(null);
  const [capStatus, setCapStatus] = useState<string | null>(null);
  const [bulkEst, setBulkEst] = useState<BulkEstimateView | null>(null);
  const [bulkStatus, setBulkStatus] = useState<string | null>(null);
  const bulkAccountsRef = useRef<string[]>([]);
  // Settings -> Sending (BP-03e).
  const [sending, setSending] = useState<SendingState | null>(null);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectCode, setConnectCode] = useState<string | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [showCapture, setShowCapture] = useState(false);
  const [watcherResult, setWatcherResult] = useState<string | null>(null);
  const [sendingBusy, setSendingBusy] = useState(false);
  // Settings -> Sending daily limit (BP-12a, SEND.cap.lower) and Today's send-gate items (GC-A7).
  const [limitInput, setLimitInput] = useState("");
  const [limitError, setLimitError] = useState<string | null>(null);
  const [limitStatus, setLimitStatus] = useState<string | null>(null);
  const [sendBlockerItems, setSendBlockerItems] = useState<import("@/lib/send/gate").SendBlocker[]>([]);
  // BP-12b: the send confirmation (with Undo) to show on Today, set by the e2e seed only for now.
  const [confirmSequenceId, setConfirmSequenceId] = useState<string | null>(null);

  // Stage, setup, plain language, agent card and blockers (BP-04b).
  const [plain, setPlain] = useState(false);
  const [today, setToday] = useState<TodayView | null>(null);
  // BP-10: first value on Today, between setup step 2 and step 3.
  const [firstValueApi, setFirstValueApi] = useState<FirstValueApi | null>(null);
  // Today's database-backed panels mount only after this page's seed and loads are done, so a
  // panel that reads once on mount never reads a half-seeded database (deck, asks, stage questions).
  const [storageReady, setStorageReady] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [blockerFailed, setBlockerFailed] = useState<Partial<Record<BlockerId, string>>>({});
  const [blockerBusy, setBlockerBusy] = useState<BlockerId | null>(null);
  const [basics, setBasics] = useState<ActiveConfig | null>(null);
  const [settingsStatus, setSettingsStatus] = useState("");
  // BP-27 WINLOSS.icp: the rubric editor opens with the suggested change filled in (?icp=…).
  const [icpEdit, setIcpEdit] = useState<DefaultsEdit | null>(null);
  useEffect(() => {
    const raw = new URLSearchParams(window.location.search).get("icp");
    if (!raw) return;
    try {
      const e = JSON.parse(raw) as DefaultsEdit;
      if (e && typeof e === "object" && e.kind === "criterion") setIcpEdit(e);
    } catch {
      // not a suggestion: the editor opens as usual
    }
  }, []);
  // BP-31: the company sign-in rule and the data-location list on Settings.
  const [signinDomain, setSigninDomain] = useState<string | null>(null);
  const [showWhere, setShowWhere] = useState(false);
  // Accounts (BP-05b): the workspace the screen reads, and the placeholder account page.
  const [accountsWs, setAccountsWs] = useState<string | null>(null);
  const [woken, setWoken] = useState<string[]>([]);
  // BP-17: the Meetings page (its workspace and the agents it uses; null deps = no Claude key yet).
  const [meetingsWs, setMeetingsWs] = useState<string | null>(null);
  const [meetingsDeps, setMeetingsDeps] = useState<MeetingsDeps | null>(null);
  // BP-18 (UI-06): the pipeline re-reads after each reply and booking check (every TICK_MS while open).
  const [meetingsRefresh, setMeetingsRefresh] = useState(0);
  const [dealsAttention, setDealsAttention] = useState<Array<{ dealId: string; company: string; stage: string; reason: string; link: string }>>([]);
  useEffect(() => {
    if (page !== "meetings") return;
    const t = setInterval(() => setMeetingsRefresh((n) => n + 1), TICK_MS);
    return () => clearInterval(t);
  }, [page]);
  const [accountsInitial, setAccountsInitial] = useState<AccountsInitial | null>(null);
  const [accountName, setAccountName] = useState<string | null>(null);
  // BP-14: the LinkedIn helper's bridge to the optional paste extension, and the Today cell count.
  const [liBridge, setLiBridge] = useState<import("@/lib/linkedin/extension-bridge").ExtensionBridge | null>(null);
  const [liCount, setLiCount] = useState(0);
  // BP-16: booking settings, Today's meetings to check, and the account's meetings.
  const [bookingView, setBookingView] = useState<BookingSettingsView | null>(null);
  const [meetingsToCheck, setMeetingsToCheck] = useState<MeetingsToCheck | null>(null);
  const [accountMeetings, setAccountMeetings] = useState<{ id: string; lines: AccountMeetingLine[] } | null>(null);
  // The account page shows the name the list remembered at once, before storage opens.
  useEffect(() => {
    if (page !== "account") return;
    let live = true;
    void import("@/lib/accounts/session-memory").then(({ recallAccountName }) => {
      const cached = recallAccountName(new URLSearchParams(window.location.search).get("id") ?? "");
      if (cached && live) setAccountName(cached);
    });
    return () => {
      live = false;
    };
  }, [page]);
  // BP-05a: open "Same company?" / "Same person?" questions (Settings).
  const [dedupe, setDedupe] = useState<DedupeQuestion[]>([]);
  const [dedupeStatus, setDedupeStatus] = useState<string | null>(null);
  // Setup wizard (BP-04a) and Settings -> Your data reached from it.
  const [setup, setSetup] = useState<{ api: SetupApi; view: SetupView } | null>(null);
  // BP-26: Outlook connect/disconnect and the other-channel tracks (setup page, Settings).
  const [outlookApi, setOutlookApi] = useState<import("@/lib/app/outlook-view").OutlookApi | null>(null);
  // BP-32: this browser's role and seat in a shared workspace (the Owner when working alone).
  const [team, setTeam] = useState<{ ctx: ActionContext; membershipId: string | null; sharingReady: boolean } | null>(null);
  useEffect(() => {
    if (team) onRole(team.ctx.role);
  }, [team, onRole]);
  const [teamWs, setTeamWs] = useState<TeamWorkspace[] | undefined>(undefined);
  const [approverDone, setApproverDone] = useState(true);
  const [teamSection, setTeamSection] = useState<TeamSection | null>(null);
  const [teammates, setTeammates] = useState<Teammate[]>([]);
  // BP-11: Today's manual path ("Copy and send yourself") and region questions.
  const [manual, setManual] = useState<{ api: ManualApi; view: ManualView } | null>(null);
  const [fromSetup, setFromSetup] = useState(false);
  // BP-33: the agency folder on Drive (e2e: the in-browser multi-user fake), or null when not shared yet.
  const [agencyEnv, setAgencyEnv] = useState<AgencyEnv | null>(null);

  const cfgRef = useRef<E2EConfig | null>(null);
  const dbRef = useRef<Db | null>(null);
  const managerRef = useRef<BackupManager | null>(null);
  const tokenRef = useRef<GoogleToken | null>(null);
  // BP-31: who Google says is signed in (email, verified, Workspace domain), for the domain rule.
  const identityRef = useRef<GoogleIdentity | null>(null);
  // BP-23 (SEC-45): when "Sign in with Google" was last clicked in this tab; memory only.
  const signedInAtRef = useRef<number | null>(null);
  const sharedRef = useRef<SharedToken | null>(null);
  const keepRef = useRef<KvBackend | null>(null);
  const driveRef = useRef<DriveTransport | null>(null);
  const keyStoreRef = useRef<KeyStore | null>(null);
  const wsIdRef = useRef<string | null>(null);
  const sendingRef = useRef<SendingController | null>(null);
  /** The Gmail-scoped token (send + read), separate from the sign-in token. */
  const gmailTokenRef = useRef<GoogleToken | null>(null);
  const [freshSignIn, setFreshSignIn] = useState(false);
  /** D277: who signed in on this browser before this page load. No token comes with it. */
  const rememberedRef = useRef<string | null>(null);
  /** The founder's address: this tab's sign-in, or the one remembered from before. */
  const founderAddress = useCallback(() => tokenRef.current?.email || rememberedRef.current, []);
  /** True once Google has confirmed the founder in this page; approving needs it (UI-09, GC-A1). */
  const [googleLive, setGoogleLive] = useState(false);

  /** D273: Google access carried between pages, and automatic backups (never under e2e fakes). */
  const holderRef = useRef<import("@/lib/auth/token-holder").TokenHolder | null>(null);
  const safetyRef = useRef<import("@/lib/app/data-safety").DataSafety | null>(null);
  const launchDepsRef = useRef<import("@/lib/app/launch-view").BrowserLaunchDeps | null>(null);
  const googleArrived = useCallback(async (): Promise<boolean> => {
    holderRef.current?.put({ signin: tokenRef.current, gmail: gmailTokenRef.current });
    return safetyRef.current ? safetyRef.current.googleArrived() : true;
  }, []);
  /** The Gmail consent also covers Drive, so one click keeps both reply checks and backups going. */
  const holdGmail = useCallback(
    (token: GoogleToken) => {
      gmailTokenRef.current = token;
      if (cfgRef.current) return;
      if (SIGNIN_SCOPES.every((s) => token.scopes.includes(s))) tokenRef.current = token;
      void googleArrived();
    },
    [googleArrived],
  );
  const dropTokens = useCallback(() => {
    tokenRef.current = null;
    gmailTokenRef.current = null;
    setGoogleLive(false);
    holderRef.current?.clear();
  }, []);

  const refreshChip = useCallback(async () => {
    if (managerRef.current) setChip(await managerRef.current.chip());
  }, []);

  const connect = useCallback(
    async (token: GoogleToken, displayName: string | null) => {
      tokenRef.current = token;
      setGoogleLive(true);
      sharedRef.current?.set(token);
      setEmail(token.email || null);
      setName(displayName ?? token.email ?? null);
      setError(null);
      setAdminGuide(false);
      setPhase("connected");
      await refreshChip();
      void googleArrived();
    },
    [refreshChip, googleArrived],
  );

  useEffect(() => {
    let cancelled = false;
    let tickTimer: ReturnType<typeof setInterval> | null = null;
    // BP-13b (D218): the post-restore re-check starts once the page is ready, so the founder always
    // sees the hold line while it is on; one try per round, spaced out, never two at once.
    let holdTimer: ReturnType<typeof setTimeout> | null = null;
    let startHoldRetry: (() => void) | null = null;
    document.body.dataset.hydrated = "true";
    {
      const sec = new URLSearchParams(window.location.search).get("section");
      setTeamSection(TEAM_SECTIONS.includes(sec as TeamSection) ? (sec as TeamSection) : null);
    }
    setFromSetup(new URLSearchParams(window.location.search).get("from") === "setup");
    // Register the real providers as the app starts (their code loads alongside storage opening).
    void providersReal().catch(() => undefined);
    const cfg = readE2EConfig(APP_ENV);
    cfgRef.current = cfg;
    if (cfg?.drill) applyDrillClock();
    // D257: load Google's sign-in script before the click, so "Continue with Google" opens its
    // pop-up straight from the click (Safari blocks a pop-up that waits on a script download).
    if (!cfg && isRealClientId(CLIENT_ID)) void loadGisScript().catch(() => undefined);
    sharedRef.current = new SharedToken(browserTokenChannel());
    // D273: the Google access an earlier page held, read while the database opens.
    const heldTokens = cfg
      ? null
      : import("@/lib/auth/token-holder")
          .then(({ createTokenHolder, pageWorker }) => (holderRef.current = createTokenHolder(pageWorker, { nowMs })).read())
          .catch(() => null);

    // DB-115: browser data belongs to one exact address. The e2e sets forceMove to exercise
    // the guided move screen deterministically; the real production address check runs in the
    // background below (its module pulls zod, kept out of the first-load bundle — UI-92).
    if (cfg?.forceMove) {
      setMoved(true);
      return;
    }

    // Signing in does not need the database — render the right screen immediately so the
    // sign-in buttons (or the connected view) never wait on storage opening.
    // BP-24 (D571): the sample opens its own database; nothing real is touched.
    const sampleNow = sampleEntry();
    let sampleHeld: import("@/lib/auth/token-holder").HeldTokens | null = null;
    const onPageHide = () => {
      const now = sampleNow ? sampleHeld : { signin: tokenRef.current, gmail: gmailTokenRef.current };
      if (now?.signin || now?.gmail) holderRef.current?.put(now);
    };
    window.addEventListener("pagehide", onPageHide);
    setAppMode(sampleNow ? "sample" : "signed_out");
    if (cfg?.autoSignedIn) {
      const token: GoogleToken = {
        accessToken: "ya29.e2e",
        scopes: SIGNIN_SCOPES,
        email: cfg.email ?? "founder@example.com",
        expiresAtMs: nowMs() + 3_600_000,
      };
      tokenRef.current = token;
      identityRef.current = { email: token.email, email_verified: cfg.emailVerified ?? true, hd: cfg.hd ?? null };
      if (cfg.signInAgeMin !== undefined) signedInAtRef.current = nowMs() - cfg.signInAgeMin * 60_000;
      sharedRef.current.set(token);
      setGoogleLive(true);
      setEmail(token.email);
      setName(cfg.name ?? token.email);
      setPhase(sampleNow ? "sample" : "connected");
      if (!sampleNow) setAppMode("connected");
    } else {
      // D277: a page load is not a sign-out. The company sign-in rule still applies.
      const who = sampleNow ? null : readRememberedSignIn(nowMs());
      if (who) {
        rememberedRef.current = who.email;
        void import("@/lib/auth/domain").then(({ checkSignInDomain, readMirror }) => {
          if (cancelled) return;
          const identity = { email: who.email, email_verified: who.emailVerified, hd: who.hd };
          if (!checkSignInDomain({ restriction: readMirror(), identity }).ok) {
            rememberedRef.current = null;
            forgetSignIn();
            setPhase("signed_out");
            return;
          }
          setEmail(who.email);
          setName(who.name ?? who.email);
          setPhase("connected");
          setAppMode("connected");
        });
      } else {
        setPhase(sampleNow ? "sample" : "signed_out");
      }
    }

    // BP-24 (D571): the sample's own database. No backup manager, no real providers, no e2e
    // seeds and no Gmail: only what each page reads to show the demo company.
    const openSamplePage = async (c: E2EConfig | null): Promise<void> => {
      const { initSampleDb } = await import("@/lib/app/browser-db");
      const db = await initSampleDb({ e2e: !!c });
      if (cancelled) {
        await db.close();
        return;
      }
      setActiveSampleDb(db);
      dbRef.current = db;
      if (c) (await import("@/lib/app/cost-view")).exposeTestDb(db);
      const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
      wsIdRef.current = ws;
      if (page === "home") {
        const view = await (await import("@/lib/app/stage-view")).loadTodayView(db, ws, false);
        if (cancelled) return;
        setToday(view);
        setPlain(view.plain);
      } else if (page === "setup") {
        const api = (await import("@/lib/app/setup-view")).createSetupApi(db, ws, null, null);
        const view = await api.load();
        if (!cancelled) setSetup({ api, view });
      } else if (page === "accounts") {
        const { loadAccountsInitial } = await import("@/lib/app/accounts-initial");
        const initial = await loadAccountsInitial(db, ws, { search: window.location.search, locale: navigator.language || "en-US", failRead: false });
        if (!cancelled) setAccountsInitial(initial);
      } else if (page === "account") {
        const id = new URLSearchParams(window.location.search).get("id") ?? "";
        const r = await db.query<{ name: string }>("select name from accounts where workspace_id = $1 and id::text = $2", [ws, id]);
        if (!cancelled) setAccountName(r.rows[0]?.name ?? null);
      }
      if (cancelled) return;
      if (page === "accounts" || page === "account" || page === "home" || page === "linkedin") setAccountsWs(ws);
      // D260: every page in the menu (and Setup, Agency) must finish loading in the sample, or it
      // waits on "Loading…" for ever. The sample's seat is the Owner's with no person behind it;
      // the action wrapper still refuses approve and send in the sample (D576).
      setTeam({ ctx: { role: "owner", ws, actorId: null }, membershipId: null, sharingReady: false });
      if (page === "linkedin") {
        const eb = await import("@/lib/linkedin/extension-bridge");
        if (!cancelled) setLiBridge(eb.inertBridge());
      }
      if (page === "meetings") {
        // No meeting agents in the sample: they would need the founder's Claude key.
        setMeetingsDeps(null);
        setMeetingsWs(ws);
      }
      if (cancelled) return;
      setReady(true);
      document.body.dataset.storage = "ready";
    };

    // Open the local database and wire the backup manager in the background. The storage
    // stack (PGlite + Drive backup) is a large dependency, so it is loaded on demand with
    // dynamic import() — it stays out of the first-load bundle and the shell renders fast
    // (UI-92 performance budget). Signing in never waits on it.
    (async () => {
      try {
        // Production-only site-address guard (DB-115). env pulls zod, so it is loaded here.
        if (APP_ENV === "production") {
          const [{ PRODUCTION_IDENTITY }, { addressMatches }] = await Promise.all([
            import("@/lib/env"),
            import("@/lib/app/site-address"),
          ]);
          if (!cancelled) setPermanentOrigin(PRODUCTION_IDENTITY.siteOrigin);
          if (!addressMatches(window.location.origin, PRODUCTION_IDENTITY.siteOrigin)) {
            if (!cancelled) setMoved(true);
            return;
          }
        }
        // BP-19: fetch the learning code this page will use alongside storage opening and finish it
        // before data-storage="ready", so leaving the page never cancels a half-loaded chunk.
        const learningCode = preloadLearning(page).catch(() => undefined);
        // Start opening the database (its worker loads PGlite and reads IndexedDB, the longest step
        // of opening) while the rest of the storage code downloads, not after it (UI-92, D219).
        const started = sampleNow ? null : import("@/lib/app/db-worker-start").then((m) => m.startDbWorker(!!cfg));
        started?.catch(() => undefined); // awaited through dbOpening below
        const browserDbCode = import("@/lib/app/browser-db");
        const dbOpening = started ? browserDbCode.then((m) => m.initBrowserDb({ e2e: !!cfg, started })) : null;
        dbOpening?.catch(() => undefined); // awaited below; this only keeps an early return quiet
        const [{ restoreAndCount }, { DriveBackupStore }, { googleDriveTransport }, { BackupManager: BackupManagerCls }] =
          await Promise.all([
            browserDbCode,
            import("@/lib/backup/drive"),
            import("@/lib/backup/drive-transport"),
            import("@/lib/backup/manager"),
          ]);
        const held = await heldTokens;
        if (sampleNow) {
          sampleHeld = held;
          await openSamplePage(cfg);
          return;
        }
        if (!dbOpening) return;
        let db = await dbOpening;
        if (cancelled) return;
        // Only the account remembered here may use it; after a sign-out in any tab nobody may.
        if (!cfg && !sampleNow && rememberedRef.current && !readRememberedSignIn(nowMs())) {
          // Another tab signed out or deleted this device while this one waited for the database (D275).
          dropTokens();
          rememberedRef.current = null;
          setEmail(null);
          setName(null);
          setPhase("signed_out");
          setAppMode("signed_out");
        }
        if (held) {
          const mine = (t: GoogleToken | null) => (t && rememberedRef.current && t.email.toLowerCase() === rememberedRef.current.toLowerCase() ? t : null);
          const signin = mine(held.signin);
          if (signin && !tokenRef.current) {
            tokenRef.current = signin;
            setGoogleLive(true); // a real, unexpired token for the remembered address (D277)
          }
          gmailTokenRef.current ??= mine(held.gmail);
          if (!rememberedRef.current && !tokenRef.current) holderRef.current?.clear();
        }
        // BP-24 (D571, D576): finish a "Clear sample data" asked for on the last page, before
        // anything opens the sample again: delete its database, and a founder gets one audit row.
        const cleared = takeSampleClear();
        if (cleared) {
          const [{ createModeSwitch }, { clearSampleData }, { deleteSampleIdb }] = await Promise.all([
            import("@/lib/auth/mode"),
            import("@/lib/sample/workspace"),
            import("@/lib/sample/browser"),
          ]);
          const founder = cleared === "founder";
          const modes = createModeSwitch({
            mode: founder ? "connected" : "signed_out",
            session: founder ? { email: founderAddress() ?? "", signedInAtMs: nowMs() } : null,
          });
          modes.enterSample();
          await clearSampleData({ modes, realDb: founder ? db : null, idempotencyId: `sample.clear:${nowMs()}`, dropSampleDb: () => deleteSampleIdb(!!cfg) });
          setAppMode(founder && founderAddress() ? "connected" : "signed_out");
        }
        // BP-13b drills: fakes of Drive and Gmail that outlive a purged browser (test-only, never in production).
        const drillMod = cfg?.drill ? await import("@/lib/app/drill-bridge") : null;
        const fakes = drillMod ? drillMod.drillFakes(cfg?.email ?? "founder@example.com") : null;
        if (drillMod && cfg?.drillNewestBackupFromDevice) await drillMod.stageOlderBackupFrom(cfg.drillNewestBackupFromDevice);
        const transport = fakes ? fakes.drive : cfg ? (await import("@/lib/app/fakes-bridge")).fakeDriveTransport({ quota: cfg.driveQuota, down: cfg.driveDown || cfg.drive === "down" }) : googleDriveTransport(() => tokenRef.current);
        dbRef.current = db;
        (await providersReal()).setRealProvidersDb(db);
        // BP-31 (D644): the sign-in mirror follows the database (so a restored backup keeps the rule).
        {
          const [{ buildBackupHeader }, domainMod] = await Promise.all([import("@/lib/backup/header"), import("@/lib/auth/domain")]);
          const restriction = (await buildBackupHeader(db)).domain_restriction;
          domainMod.writeMirror(restriction);
          if (!cancelled) setSigninDomain(restriction);
        }
        driveRef.current = transport;
        (await providersReal()).setRealProvidersDrive(() => driveRef.current);
        const store = new DriveBackupStore({
          transport,
          getToken: () => (fakes?.googleDisabled() ? null : tokenRef.current),
          nowMs,
        });
        const backupDevice = cfg ? "this-device" : (await import("@/lib/app/device-name")).backupDeviceName();
        // BP-13b launch (D482): restore from Drive when this browser is empty, the post-restore
        // hold, an interrupted backup, Google pausing our client. Runs before anything reads data.
        const prepareLaunch = async (current: Db) => {
          const lv = await import("@/lib/app/launch-view");
          const { GmailAdapter, gmailFetchTransport } = await import("@/lib/mail/gmail");
          const gmailT = fakes ? fakes.gmail : cfg ? (await import("@/lib/app/fakes-gmail")).fakeGmailTransport({ address: cfg.email ?? "founder@example.com", nowMs }).transport : gmailFetchTransport();
          const gmail = new GmailAdapter({ transport: gmailT, getToken: () => gmailTokenRef.current ?? (fakes ? fakes.gmailToken() : null), nowMs });
          const wsL = (await current.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
          const launchDeps = {
            ws: wsL,
            e2e: !!cfg,
            store,
            gmail,
            mailboxId: "",
            deviceId: backupDevice,
            nowMs,
            requestToken: async () =>
              fakes?.googleDisabled() ? { ok: false as const, error: "invalid_client" } : { ok: true as const, token: tokenRef.current },
          };
          launchDepsRef.current = { ...launchDeps, db: current };
          return { lv, launchDeps };
        };
        // On the live site this runs once Google is connected, after the page is ready (startDataSafety below).
        if (cfg && tokenRef.current) {
          const { lv, launchDeps } = await prepareLaunch(db);
          const out = await lv.launchInBrowser({ ...launchDeps, db });
          if (cancelled) return;
          db = out.db;
          dbRef.current = db;
          (await providersReal()).setRealProvidersDb(db);
          setLaunchNotes(out.notes);
          if (out.result.recovery === "pending") {
            // Keep trying the post-restore check; the hold line goes when it finishes.
            const retry = () => {
              holdTimer = setTimeout(async () => {
                if (cancelled) return;
                const r = await lv.resumeInBrowser({ ...launchDeps, db: dbRef.current! }, 1).catch(() => null);
                if (cancelled) return;
                if (!r || r.result.recovery === "pending") return retry();
                setLaunchNotes((prev) => (prev ? { ...prev, hold: null } : prev));
              }, HOLD_RETRY_MS);
            };
            startHoldRetry = retry;
          }
        }
        // BP-23 runs after any restore above, so a restored database replays erasures too.
        // BP-23 (DB-98, DB-101, D561): merge the keep store and Drive's keep files and replay every
        // erasure before any screen reads people.
        {
          const [{ applyKeepOnOpen }, { memoryBackend }, { keepIdbBackend }] = await Promise.all([
            import("@/lib/rights/keep-store"),
            import("@/lib/ai/keystore"),
            import("@/lib/rights/keep-idb"),
          ]);
          keepRef.current = cfg ? memoryBackend() : keepIdbBackend();
          if (!db.readOnly) await applyKeepOnOpen(db, { keep: keepRef.current, drive: transport });
          if (cancelled) return;
        }
        managerRef.current = new BackupManagerCls({ db, store, deviceId: backupDevice, nowMs, restoreAndCount });
        if (drillMod && fakes) {
          const wsD = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
          await drillMod.installDrillBridge({
            fakes,
            getDb: () => dbRef.current!,
            ws: wsD,
            address: cfg?.email ?? "founder@example.com",
            manager: () => managerRef.current,
            refresh: async () => {
              await refreshChip();
              const db0 = dbRef.current;
              if (!db0) return;
              const { headerStatus } = await import("@/lib/recovery/launch");
              const h = await headerStatus(db0, { nowMs: nowMs() });
              setLaunchNotes((prev) => ({ restored: null, hold: null, paused: null, comparison: null, alert: null, ...prev, problem: h.problem }));
            },
            operator: async () => (sendingRef.current ? (await sendingRef.current.gateDeps()).operator : null),
            renewTokens: () => {
              if (tokenRef.current) tokenRef.current = { ...tokenRef.current, expiresAtMs: nowMs() + 3_600_000 };
              if (gmailTokenRef.current) gmailTokenRef.current = { ...gmailTokenRef.current, expiresAtMs: nowMs() + 3_600_000 };
            },
          });
        }
        if (cfg) (await import("@/lib/app/cost-view")).exposeTestDb(db);

        // BP-04a + BP-04b: e2e setup state (real actions only), then what this page shows. Loaded
        // on demand (UI-92); done before data-storage="ready" so a test never sees a half state.
        const wsSetup = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
        wsIdRef.current = wsSetup;
        // BP-29 (F-S9-08, D623): the 12-month retention purge, leader tab only, after overdue work
        // is re-evaluated (inside the purge), before any screen reads people.
        if (!db.readOnly) {
          const [{ runRetentionPurge, keepAfterPurge }, { verifiedBackup }] = await Promise.all([import("@/lib/retention/purge"), import("@/lib/app/rights-view")]);
          const zone = cfg?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
          const at = nowMs();
          const purge = await runRetentionPurge(db, { ws: wsSetup, nowMs: at, zone }, { files: (await deviceFiles()) ?? undefined });
          if (purge.removed > 0) {
            const manager = managerRef.current;
            await clearSafetyCopies();
            const { withBackupLock } = await import("@/lib/backup/auto");
            void withBackupLock(() => keepAfterPurge(db, {
              ws: wsSetup,
              nowMs: at,
              keep: keepRef.current!,
              drive: transport,
              backup: manager ? verifiedBackup(db, () => manager.backupNow()) : null,
            }));
          }
          if (cancelled) return;
        }
        const setupMod = await import("@/lib/app/setup-view");
        const sv = await import("@/lib/app/stage-view");
        if (cfg) await setupMod.seedSetupForE2E(db, wsSetup, cfg);
        if (cfg) await sv.seedStageForE2E(db, wsSetup, cfg);
        // BP-33: an e2e agency or sign-off guest on the in-browser multi-user Drive (never in normal use).
        let agencyCtx: ActionContext | null = null;
        if (cfg?.agency || cfg?.guest) {
          const ag = await (await import("@/lib/app/agency-e2e")).seedAgencyForE2E(db, wsSetup, cfg, nowMs);
          agencyCtx = ag.ctx;
          if (!cancelled) setAgencyEnv(ag.env);
        }
        // BP-32: shared-workspace seat (e2e team on the fake Drive, or the Owner working alone).
        {
          const teamMod = await import("@/lib/shared/team");
          const seat = agencyCtx
            ? { ctx: agencyCtx, membershipId: null }
            : cfg
            ? await (await import("@/lib/app/team-e2e")).seedTeamForE2E(db, wsSetup, cfg)
            : await teamMod.ownerSeatContext(db, wsSetup);
          // BP-32/BP-33: a prepared draft for a teammate's queue (e2e only; the real store).
          if (cfg?.seedDraft) await (await import("@/lib/app/team-drafts-e2e")).seedTeamDraftForE2E(db, wsSetup, cfg.seedDraft, seat.ctx);
          if (!cancelled) {
            const roleWord = teamMod.ROLE_WORDS[seat.ctx.role];
            setTeam({ ...seat, sharingReady: !!cfg?.team });
            setApproverDone(await teamMod.approverChosen(db));
            const tm = await teamMod.loadTeam(db, wsSetup, nowMs());
            setTeammates(tm.members.filter((m) => m.status === "active" && m.role !== "viewer" && m.userId).map((m) => ({ userId: m.userId as string, label: m.label })));
            if (cfg?.team?.workspaces && cfg.team.workspaces > 1) {
              setTeamWs(
                Array.from({ length: cfg.team.workspaces }, (_, i) => ({
                  id: i === 0 ? wsSetup : `e2e-ws-${i}`,
                  name: i === 0 ? WORKSPACE : `Client workspace ${i}`,
                  role: i === 0 ? roleWord : "Viewer",
                })),
              );
            }
          }
        }
        // BP-05a: a researched account or an open dedupe question (real actions only).
        if (cfg?.seedAccount || cfg?.seedDedupe) await (await import("@/lib/app/research-e2e")).seedResearchForE2E(db, wsSetup, cfg);
        // BP-26: Outlook already connected (e2e only, through the real action and the fake MSAL).
        if (cfg?.seedBp26) {
          await (await import("@/lib/app/outlook-view")).seedBp26ForE2E(db, wsSetup, cfg.seedBp26, { nowMs, founderEmail: cfg.email ?? "founder@example.com" });
          // BP-26 part 2: follow-up fixtures (not-now, slots, out-of-office, referral, no-show, region, re-engage).
          await (await import("@/lib/app/followups-e2e")).seedFollowupsForE2E(db, wsSetup, cfg.seedBp26, { nowMs: nowMs(), zone: ZONE });
        }
        // BP-19: learning fixtures (e2e only); the weekly job runs once storage is ready (below).
        if (cfg?.learning) await (await import("@/lib/app/learning-e2e")).seedLearningForE2E(db, wsSetup, cfg);
        // BP-28: proposals, an applied change and variant counts (e2e only).
        if (cfg?.seedBp28) await (await import("@/lib/app/learning-extras")).seedLearningExtrasForE2E(db, wsSetup, cfg.seedBp28);
        // BP-28: Today's drafts under config versions 1 and 2, for the "What changed" badge. Today
        // only, so the Accounts fixtures (which seed only into an empty account list) are untouched.
        if (cfg?.seedBp28?.applied && page === "home") {
          await (await import("@/lib/app/deck-e2e")).seedDeckForE2E(db, wsSetup, { drafts: 2 }, { key: "learn", configVersions: [1, 2] });
        }
        if (cfg?.rights === "seeded") await (await import("@/lib/app/rights-e2e")).seedRightsForE2E(db, wsSetup, transport);
        // BP-06: the account page seed (e2e only; real actions for the account and its people).
        if (cfg?.account) await (await import("@/lib/app/account-e2e")).seedAccountForE2E(db, wsSetup, cfg);
        // BP-07: Acme's draft sequence (e2e only; the real store).
        if (cfg?.account && cfg.drafts) await (await import("@/lib/app/drafts-e2e")).seedDraftsForE2E(db, wsSetup, cfg);
        // BP-11: setup step, send mode, legal identity, outreach and manual-path fixtures.
        if (cfg) await (await import("@/lib/app/bp11-e2e")).seedBp11ForE2E(db, wsSetup, cfg, { page, nowMs: nowMs() });
        // BP-12b: sending lock, scheduled steps, pause and the send confirmation (e2e only).
        if (cfg?.sending || cfg?.scheduled || cfg?.paused || cfg?.confirmation) {
          const s12 = await (await import("@/lib/app/bp12b-e2e")).seedBp12bForE2E(db, wsSetup, cfg, { deviceId: DEVICE_ID, deviceName: "This browser", nowMs: nowMs() });
          if (!cancelled) setConfirmSequenceId(s12.confirmSequenceId);
        }
        if (cfg?.seedDeck) await (await import("@/lib/app/deck-e2e")).seedDeckForE2E(db, wsSetup, cfg.seedDeck);
        // BP-13: manual daily check, health pause, hard bounce and opt-out fixtures (e2e only).
        if (cfg?.seedBp13) await (await import("@/lib/app/bp13-e2e")).seedBp13ForE2E(db, wsSetup, cfg.seedBp13, { email: cfg.email ?? "founder@example.com", nowMs: nowMs() });
        if (cfg?.seedQuestion && page === "home") {
          const { openQuestion } = await import("@/lib/jobs/questions");
          const open = await db.query("select 1 from agent_questions where status = 'open' limit 1");
          if (open.rows.length === 0) {
            await openQuestion(db, {
              ws: wsSetup,
              question: "Is operations the right team at Deck Co?",
              options: [
                { id: "yes", label: "Yes" },
                { id: "finance", label: "No, finance" },
              ],
              safeDefault: "skip_contact",
              expiresAtMs: nowMs() + 86_400_000,
            });
          }
        }
        // BP-09: approval fixtures (e2e only; approvals only through approveSequence).
        if (cfg?.seedDeck?.unusual || cfg?.seedBulk || cfg?.seedApproved) await (await import("@/lib/app/approval-e2e")).seedApprovalForE2E(db, wsSetup, cfg, nowMs());
        if (cfg?.backupVerified || cfg?.sending === "here") {
          const v = await db.query<{ n: number }>("select count(*)::int as n from backups where verified_at is not null");
          if (Number(v.rows[0].n) === 0) await managerRef.current?.backupNow();
        }
        // The key store exists before the page is ready, so "Save and test" never silently
        // no-ops when pressed right after the page shows (D142, D341).
        // Setup needs it too: step 0's shared-facts agent uses the founder's key (BP-05a).
        if (page === "home" || page === "settings" || page === "setup" || page === "meetings" || page === "replies") {
          const { KeyStore: KeyStoreCls, memoryBackend, idbBackend } = await import("@/lib/ai/keystore");
          const keyStore = new KeyStoreCls({ backend: cfg ? memoryBackend() : idbBackend() });
          keyStoreRef.current = keyStore;
          if (cfg?.claudeKey && !(await keyStore.has())) await keyStore.save(["sk-ant-api03", "E2EFAKE"].join("-"));
        }
        if (page === "home") {
          const view = await sv.loadTodayView(db, wsSetup, await keyStoreRef.current!.has());
          if (cancelled) return;
          setToday(view);
          setPlain(view.plain);
          setCardOpen(!view.agentCardSeen);
          const fv = await import("@/lib/app/first-value-view");
          if (await fv.firstValueDue(db, wsSetup)) {
            if (cancelled) return;
            setFirstValueApi(fv.createFirstValueApi(db, wsSetup, cfg, keyStoreRef.current));
          }
          // BP-11: the manual path and region questions (loaded on demand, UI-92).
          const mv = await import("@/lib/app/manual-view");
          const m = await mv.loadManualToday(db, wsSetup, {
            founderEmail: () => founderAddress() ?? cfg?.email ?? null,
            clipboardBlocked: cfg?.clipboard === "blocked",
          });
          if (cancelled) return;
          setManual(m);
        } else if (page === "settings") {
          const view = await sv.loadBasicsView(db, wsSetup);
          if (cancelled) return;
          setBasics(view.config);
          setPlain(view.plain);
        } else if (page === "setup") {
          // D269: setup connects Gmail itself and sends the test through this tab's Gmail access.
          // After a page load the sign-in token is gone, so the address also comes from the
          // connected mailbox, the one saved on this device, or this tab's first sign-in.
          const { setupAddresses } = await import("@/lib/setup/setup-address");
          const savedAddress = (await setupAddresses(db, null)).founder;
          // D277: the connected mailbox still shows as connected after a page load.
          const mailbox = (await (await import("@/lib/mail/mailbox")).getActiveMailbox(db, "gmail"))?.address ?? null;
          const api = setupMod.createSetupApi(db, wsSetup, cfg, keyStoreRef.current, {
            founderEmail: () => founderAddress() || gmailTokenRef.current?.email || cfg?.email || savedAddress || null,
            gmail: () => (gmailTokenRef.current ? (sendingRef.current?.gmail ?? null) : null),
            gmailAddress: () => gmailTokenRef.current?.email ?? mailbox,
            connectGmail: async () => {
              const controller = sendingRef.current;
              if (!controller) return { ok: false, message: "Still loading. Try again." };
              const { resp, accountEmail } = await askGoogleForGmail();
              // Never a second Google account: after a page load the address on this device still binds.
              const { expected } = await setupAddresses(db, founderAddress());
              const r = await controller.reconnect(resp, accountEmail, expected);
              if (!r.ok) return { ok: false, message: r.message };
              holdGmail(r.token);
              await controller.tick({ opening: true }).catch(() => undefined);
              return { ok: true, address: r.token.email };
            },
          });
          const view = await api.load();
          if (cancelled) return;
          setSetup({ api, view });
        }
        if (page === "setup" || page === "settings") {
          const ov = await import("@/lib/app/outlook-view");
          if (cancelled) return;
          setOutlookApi(ov.createOutlookApi(db, wsSetup, { nowMs, e2e: cfg ? (cfg.seedBp26 ?? {}) : null, founderEmail: cfg?.email ?? founderAddress() ?? "", clientId: MS_CLIENT_ID }));
        }
        // Accounts (BP-05b): e2e fixtures (accounts, spend) before the screen reads anything.
        if (page === "accounts" || page === "account") {
          if (cfg) {
            await (await import("@/lib/app/accounts-view")).seedAccountsForE2E(db, wsSetup, cfg);
            const cv = await import("@/lib/app/cost-view");
            await cv.seedCostForE2E(db, wsSetup, cfg, nowMs(), cv.founderZone());
          }
          if (cfg) await (await import("@/lib/app/booking-e2e")).seedBookingForE2E(db, wsSetup, cfg as never);
          if (page === "account") {
            const id = new URLSearchParams(window.location.search).get("id") ?? "";
            const r = await db.query<{ id: string; name: string }>("select id, name from accounts where workspace_id = $1 and id::text = $2", [wsSetup, id]);
            if (!cancelled) setAccountName(r.rows[0]?.name ?? null);
            if (r.rows[0]) {
              const lines = await (await import("@/lib/app/booking-view")).loadAccountMeetings(db, wsSetup, r.rows[0].id, ZONE);
              if (!cancelled) setAccountMeetings({ id: r.rows[0].id, lines });
            }
          }
          if (page === "accounts") {
            const { loadAccountsInitial } = await import("@/lib/app/accounts-initial");
            const initial = await loadAccountsInitial(db, wsSetup, {
              search: window.location.search,
              locale: navigator.language || "en-US",
              failRead: !!cfg?.failAccountsRead,
            });
            if (!cancelled) setAccountsInitial(initial);
          }
          // BP-25 (D582): snoozes whose date passed or whose signal fired return once, with the reason.
          if (page === "accounts") {
            const back = await (await import("@/lib/accounts/snooze")).wakeSnoozed(db, wsSetup, { nowMs: nowMs() });
            if (!cancelled && back.length) setWoken(back.map((b) => b.text));
          }
          if (!cancelled) setAccountsWs(wsSetup);
        }
        // BP-23: Your data page and Settings -> Notifications.
        const makeRights = async () => {
          const { createRightsApi } = await import("@/lib/app/rights-view");
          return createRightsApi({
            db,
            ws: wsSetup,
            drive: transport,
            keep: keepRef.current!,
            signedInAtMs: () => signedInAtRef.current,
            backupNow: async () => (managerRef.current ? managerRef.current.backupNow() : { ok: false }),
            closeOtherTabs: async () => (await import("@/lib/app/db-alone")).askOtherTabsToLetGo(),
            files: deviceFiles,
            clearSafetyCopies,
            dropDatabase: async () => {
              const { dropBrowserDb, withDatabaseAlone } = await import("@/lib/app/db-alone");
              await withDatabaseAlone(
                async () => {
                  await db.close();
                  dbRef.current = null;
                  await dropBrowserDb(cfg ? "/pglite/gtm-dashboard-e2e" : "/pglite/gtm-dashboard");
                  forgetSignIn(); // before the other tabs open again: none may bring it back
                },
                { untilReload: false },
              );
            },
            signOut: async () => {
              safetyRef.current?.stop();
              safetyRef.current = null;
              dropTokens();
              rememberedRef.current = null;
              setGoogleLive(false);
              forgetSignIn();
              signedInAtRef.current = null;
              setWsDeleted(true);
              setEmail(null);
              setName(null);
              setPhase("signed_out");
            },
            save: (fileName, blob) => {
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = fileName;
              a.click();
              setTimeout(() => URL.revokeObjectURL(url), 1000);
            },
          });
        };
        if (page === "data") {
          const api = await makeRights();
          if (!cancelled) setRights(api);
        }
        if (page === "settings") {
          const [{ readNotifPrefs, defaultNotifPrefs, readPrefs }, { nextDigestAt }] = await Promise.all([import("@/lib/notify/prefs"), import("@/lib/notify/digest")]);
          const tz = cfg?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
          const saved = await readNotifPrefs(db, wsSetup);
          const p = saved ? { ...saved, tz } : defaultNotifPrefs(tz);
          const types = await readPrefs(db, { ws: wsSetup });
          const { lastPurge } = await import("@/lib/retention/purge");
          const lp = await lastPurge(db, { ws: wsSetup });
          if (!cancelled) setPurgeLine(purgeText(lp, tz));
          if (!cancelled) {
            setNotif({ ...p, nextLabel: digestLabel(nextDigestAt(p, nowMs()), p.tz) });
            setTypePrefs(livePause(types, nowMs()));
          }
        }
        if (cfg?.seedAccounts) await (await import("@/lib/app/later-e2e")).seedLaterForE2E(db, wsSetup, cfg);
        if (page === "settings" || page === "accounts") {
          const [{ appVendors }, { idbBackend }] = await Promise.all([import("@/lib/app/vendors-e2e"), import("@/lib/ai/keystore")]);
          if (!cancelled) setEnrichDeps({ vendors: appVendors(APP_ENV, !!cfg), keyBackend: idbBackend() });
          const sec = new URLSearchParams(window.location.search).get("section");
          if (!cancelled) setLaterSection(sec === "data-sources" || sec === "meetings" ? sec : null);
        }
        // BP-14: e2e LinkedIn fixture (BP-07 tables only), then the extension bridge.
        if (page === "linkedin" || page === "home" || page === "settings") {
          if (cfg?.seedLinkedIn) await (await import("@/lib/app/linkedin-e2e")).seedLinkedInForE2E(db, wsSetup, cfg.seedLinkedIn, nowMs());
          if (page === "linkedin") {
            const eb = await import("@/lib/linkedin/extension-bridge");
            if (!cancelled) setLiBridge(cfg?.fakeExtension ? eb.fakeBridge(cfg.fakeExtension) : eb.chromeBridge());
          }
          if (!cancelled) setAccountsWs(wsSetup);
        }
        // Meetings (BP-17): e2e fixtures and fakes, or the agents on the founder's own key.
        if (page === "meetings") {
          const mv = await import("@/lib/app/meetings-view");
          let deps: MeetingsDeps | null;
          if (cfg) {
            const me = await import("@/lib/app/meetings-e2e");
            await me.seedMeetingsForE2E(db, wsSetup, cfg as never, nowMs());
            if (cfg.seedBp27) await (await import("@/lib/app/kit-extras-e2e")).seedBp27ForE2E(db, wsSetup, cfg.seedBp27, nowMs(), ZONE);
            deps = me.fakeMeetingsDeps(cfg as never);
          } else {
            deps = await mv.createMeetingsDeps(db, wsSetup, keyStoreRef.current, { nowMs, zone: ZONE });
          }
          if (!cancelled) {
            setMeetingsDeps(deps);
            setMeetingsWs(wsSetup);
          }
        }
        setReady(true);
        await refreshChip();

        // Settings -> Cost and the test-only bulk-run route (BP-03d). Loaded on demand (UI-92).
        if (page === "settings" || page === "bulk") {
          const wsRow0 = await db.query<{ id: string }>("select id from workspaces limit 1");
          if (cancelled) return;
          const ws0 = wsRow0.rows[0].id;
          wsIdRef.current = ws0;
          const cv = await import("@/lib/app/cost-view");
          const zone = cv.founderZone();
          if (cfg) await cv.seedCostForE2E(db, ws0, cfg, nowMs(), zone);
          if (page === "settings") {
            const view = await cv.loadCostView(db, ws0, nowMs(), zone);
            if (!cancelled) {
              setCostView(view);
              setCapInput(view.capUsd.toFixed(2));
            }
          } else if (cfg) {
            const n = cfg.bulkAccounts ?? 11;
            bulkAccountsRef.current = Array.from({ length: n }, (_, i) => `test-account-${i + 1}`);
            const { bulkEstimate } = await import("@/lib/cost/actions");
            const est = await bulkEstimate(db, ws0, n);
            if (!cancelled) setBulkEst(est);
          }
        }

        // Settings -> AI (BP-03a). The key store is separate from the database; it is loaded on
        // demand so it stays out of the first-load bundle (UI-92). Seed and load any open
        // question for the ASK.answer e2e / the real product.
        if (page === "settings") {
          const wsRow = await db.query<{ id: string }>("select id from workspaces limit 1");
          if (cancelled) return;
          wsIdRef.current = wsRow.rows[0].id;
          const { maskKey } = await import("@/lib/ai/keystore");
          const keyStore = keyStoreRef.current!;
          const existingKey = await keyStore.get();
          if (!cancelled && existingKey) setKeyMasked(maskKey(existingKey));
          if (cfg?.seedQuestion) {
            const { openQuestion } = await import("@/lib/jobs/questions");
            await openQuestion(db, {
              ws: wsIdRef.current,
              question: "Is Dana the right contact at Acme?",
              options: [
                { id: "yes", label: "Yes" },
                { id: "no", label: "No, skip" },
              ],
              safeDefault: "no",
              expiresAtMs: nowMs() + 86_400_000,
            });
          }
          const q = await db.query<{ id: string; question: string; options: { id: string; label: string }[] }>(
            "select id, question, options from agent_questions where status = 'open' and (unlocks is null or unlocks not like 'dedupe:%') order by created_at desc limit 1",
          );
          // BP-05a: "Same company?" / "Same person?" questions are answered with DEDUPE.answer.
          const { openDedupeQuestions } = await import("@/lib/research/accounts");
          const dq = await openDedupeQuestions(db, wsIdRef.current);
          if (!cancelled) setDedupe(dq);
          if (!cancelled && q.rows.length) {
            setQuestion({ id: q.rows[0].id, question: q.rows[0].question, options: q.rows[0].options });
          }

        }

        // Settings -> Sending (BP-03e): the Gmail controller, on demand (UI-92). Today needs it
        // too, for the Blockers panel's "Connect Gmail" (BP-04b, BLOCKER.action).
        if (page === "settings" || page === "home" || page === "setup") {
          const wsRowS = await db.query<{ id: string }>("select id from workspaces limit 1");
          if (cancelled) return;
          wsIdRef.current = wsRowS.rows[0].id;
          const { SendingController: SendingControllerCls } = await import("@/lib/app/sending");
          const ctx = { role: "owner" as const, ws: wsIdRef.current, actorId: null };
          let gmailTransport;
          if (cfg) {
            // e2e only (window.__GTM_E2E__): the fake Gmail and its seeds, loaded on demand (UI-92).
            const { setupE2EGmail } = await import("@/lib/app/e2e-gmail-setup");
            gmailTransport = await setupE2EGmail({ db, ctx, cfg, nowMs, setToken: (t) => (gmailTokenRef.current = t) });
          }
          if (cancelled) return;
          const controller = new SendingControllerCls({
            db,
            ctx,
            getToken: () => gmailTokenRef.current,
            nowMs,
            zone: ZONE,
            deviceId: DEVICE_ID,
            deviceName: "This browser",
            transport: gmailTransport,
            // BP-12b e2e only: the operator flag (status.json) says sending is off.
            ...(cfg?.operatorStatus === "off"
              ? { readOperator: async () => ({ ok: false as const, reason: "off" as const, message: "Sending is paused for now. Try again later.", checkedAtMs: nowMs() }) }
              : {}),
            notify: (r) => {
              if (typeof Notification !== "undefined" && Notification.permission === "granted") {
                new Notification("New reply", { body: `${r.from} replied. Their follow-ups are stopped.` });
              }
            },
          });
          sendingRef.current = controller;
          // BP-12b e2e: "sending: here" also has a started send session (the founder's click in real use).
          if (cfg?.sending === "here" && gmailTokenRef.current) await controller.startSession().catch(() => undefined);
          setSending(await controller.state());
          const bv = await import("@/lib/app/booking-view");
          const reloadMeetingsToCheck = async () => {
            const m = await bv.loadMeetingsToCheck(db, wsIdRef.current ?? "", ZONE);
            if (!cancelled) setMeetingsToCheck(m);
            // BP-18: Today's "Deals that need attention" (stalled only, at most 3), after each check.
            const deals = await (await import("@/lib/pipeline/board")).dealsNeedingAttention(db, wsIdRef.current ?? "", nowMs());
            if (!cancelled) setDealsAttention(deals);
          };
          // BP-12a: the send-gate provider reads this tab's gate deps (fail closed until set).
          (await providersReal()).setRealSendGateDeps(() => controller.gateDeps());
          // JOB-44 (BP-26): jobs that came due while the app was closed (a no-show at 3 am) run
          // before the send loop's first tick.
          await (await import("@/lib/jobs/on-open")).runOnOpen(db, { ws: wsIdRef.current ?? "", nowMs: nowMs(), zone: ZONE }).catch(() => undefined);
          const first = await controller.state();
          setSending(first);
          if (first.limit) setLimitInput(String(first.limit.cap));
          if (page === "home") {
            const items = await controller.todayBlockers();
            if (!cancelled) setSendBlockerItems(items);
          }
          if (page === "home") {
            // The Gmail item reads mailboxes, which the e2e seed above may have just written.
            const sv = await import("@/lib/app/stage-view");
            const view = await sv.loadTodayView(db, wsIdRef.current, (await keyStoreRef.current?.has()) ?? false);
            if (!cancelled) setToday(view);
            // BP-16: the Gmail check (replies and bookings) runs on Today too, on open and every minute.
            if (gmailTokenRef.current) await controller.tick({ opening: true }).catch(() => undefined);
            await reloadMeetingsToCheck();
            // BP-17: the day-before digest entry and the 2-hours-before alert, while the app is open.
            const prep = await import("@/lib/meetings/prep");
            await prep.runPrepNotifications(db, { ws: wsIdRef.current ?? "", nowMs: nowMs(), zone: ZONE }).catch(() => undefined);
            tickTimer = setInterval(() => {
              void (async () => {
                await prep.runPrepNotifications(db, { ws: wsIdRef.current ?? "", nowMs: nowMs(), zone: ZONE }).catch(() => undefined);
                // BP-26: the no-show scan while the app is open (well within 1 hour of a missed start).
                await (await import("@/lib/jobs/on-open")).runOnOpen(db, { ws: wsIdRef.current ?? "", nowMs: nowMs(), zone: ZONE }).catch(() => undefined);
                if (!gmailTokenRef.current) return;
                await controller.tick();
                await reloadMeetingsToCheck();
              })().catch(() => undefined);
            }, TICK_MS);
          } else if (gmailTokenRef.current) {
            await controller.tick({ opening: true });
            if (!cancelled) setSending(await controller.state());
          }
          if (page === "settings") {
            const v = await bv.loadBookingSettings(db, wsIdRef.current ?? "", nowMs(), ZONE);
            if (!cancelled) setBookingView(v);
          }
          if (page === "settings") tickTimer = setInterval(() => {
            void (async () => {
              if (!gmailTokenRef.current) return;
              await controller.tick();
              if (!cancelled) setSending(await controller.state());
            })().catch(() => undefined);
          }, TICK_MS);
        }
        // Test-visible outcome of opening storage and loading this page's stored data (like
        // data-hydrated, UI-80): e2e waits on this event instead of guessing how long PGlite
        // takes to open (issue #10, D166).
        await learningCode;
        // D273: automatic backups, and bringing data back, as soon as Google is connected.
        if (!cancelled && !cfg) {
          const { startDataSafety, takeNote, UPDATE_NOT_FINISHED } = await import("@/lib/app/data-safety");
          const note = takeNote();
          if (db.migrateResult.failed) setLaunchNotes((prev) => ({ restored: null, hold: null, problem: null, paused: null, comparison: null, ...prev, alert: UPDATE_NOT_FINISHED }));
          if (note) setNotice(note);
          const { launchDeps } = await prepareLaunch(db);
          if (cancelled) return;
          safetyRef.current = startDataSafety({
            launch: launchDeps,
            getDb: () => dbRef.current,
            manager: managerRef.current,
            hasDrive: () => liveToken(tokenRef.current),
            hasGmail: () => liveToken(gmailTokenRef.current),
            refreshChip,
            notes: setLaunchNotes,
            keep: keepRef.current!,
            drive: transport,
            finishDeletion: async () => (await makeRights()).finishDeletion(),
          });
          if (liveToken(tokenRef.current)) void safetyRef.current.googleArrived();
        }
        if (!cancelled) {
          setStorageReady(true);
          document.body.dataset.storage = "ready";
          startHoldRetry?.();
        }
        // BP-19: the security alerts hook and the weekly learning job (idempotent by week, D542),
        // after the page is ready so they never slow opening (UI-92). Its code is already loaded,
        // so leaving the page cancels no download. Never throws.
        if (!cancelled) void runLearningOnOpen(db, wsSetup);
      } catch (e) {
        if (!cancelled) document.body.dataset.storage = "failed";
        if (!cancelled) setNotice(`Couldn't open local storage: ${(e as Error)?.message ?? String(e)}`);
      }
    })();

    return () => {
      cancelled = true;
      if (tickTimer) clearInterval(tickTimer);
      if (holdTimer) clearTimeout(holdTimer);
      window.removeEventListener("pagehide", onPageHide);
      safetyRef.current?.stop();
      safetyRef.current = null;
      delete document.body.dataset.storage;
    };
  }, [refreshChip, dropTokens, founderAddress, holdGmail]);

  /** `expected` holds a repeat sign-in to the account already on this browser (SEC-19). */
  const signIn = useCallback(async (expected: string | null) => {
    setError(null);
    setAdminGuide(false);
    const cfg = cfgRef.current;
    let resp: unknown;
    let accountEmail: string | null;
    let displayName: string | null;
    let hd: string | null;
    let emailVerified: boolean;
    if (cfg) {
      resp = await (await import("@/lib/app/fakes-bridge")).fakeSignInResponse(cfg.signin ?? "success");
      accountEmail = cfg.email ?? "founder@example.com";
      displayName = cfg.name ?? accountEmail;
      hd = cfg.hd ?? null;
      emailVerified = cfg.emailVerified ?? true;
    } else {
      // D257: say why instead of doing nothing when this site has no Google sign-in set up, or
      // when Google's sign-in script cannot load.
      if (!isRealClientId(CLIENT_ID)) {
        setError("Google sign-in isn't set up on this site yet. Use Try with sample data for now.");
        return;
      }
      let g: Awaited<ReturnType<typeof requestGoogleToken>>;
      try {
        g = await requestGoogleToken(CLIENT_ID, SIGNIN_REQUEST_SCOPES);
      } catch {
        setError("Google sign-in couldn't load. Check your connection, then try again.");
        return;
      }
      resp = g.resp;
      accountEmail = g.accountEmail;
      displayName = g.name;
      hd = g.hd ?? null;
      emailVerified = g.emailVerified ?? false;
    }
    const { interpretTokenResponse } = await import("@/lib/auth/signin");
    const r = interpretTokenResponse(resp, { nowMs: nowMs(), neededScopes: SIGNIN_SCOPES, accountEmail, expectedEmail: expected });
    if (!r.ok) {
      setError(r.message);
      if (r.code === "admin_blocked") setAdminGuide(true);
      return;
    }
    // BP-31 (D640): the company domain rule, checked before anything opens; a refusal only discards.
    const identity: GoogleIdentity = { email: accountEmail ?? "", email_verified: emailVerified, hd };
    const { completeSignIn, readMirror } = await import("@/lib/auth/domain");
    const admitted = await completeSignIn(
      { restriction: readMirror(), identity, token: r.token },
      {
        openDatabase: async () => {
          identityRef.current = identity;
          signedInAtRef.current = nowMs();
          await connect(r.token, displayName);
        },
        readDrive: async () => {},
        discardToken: () => {
          tokenRef.current = null;
        },
      },
    );
    if (admitted.ok) rememberSignIn({ email: identity.email, name: displayName, emailVerified, hd }, nowMs());
    if (!admitted.ok) setError(admitted.message);
    else if (page === "home" && (!cfg || (cfg as { openSetupOnSignIn?: boolean }).openSetupOnSignIn)) setFreshSignIn(true);
  }, [connect, page]);
  const onGoogle = useCallback(() => signIn(rememberedRef.current), [signIn]);
  /** Drive needs a token, and a page load drops it: ask Google from the founder's own click. */
  const withToken = useCallback(async (): Promise<boolean> => {
    if (!liveToken(tokenRef.current)) await onGoogle();
    if (!liveToken(tokenRef.current)) {
      setNotice("Google didn't sign you in, so nothing was done. Try again.");
      return false;
    }
    // D273: work missing here comes back before anything is saved over it (this page then reloads).
    return googleArrived();
  }, [onGoogle, googleArrived]);
  const forgetFounder = useCallback(() => {
    rememberedRef.current = null;
    setGoogleLive(false);
    forgetSignIn();
    dropTokens();
  }, [dropTokens]);

  // D269: a link to one Settings panel (the setup tracker's) scrolls to it. The panels render
  // after the page loads, so the browser's own jump to the address finds nothing yet.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (page !== "settings" || !storageReady || !id) return;
    let tries = 0;
    let settled = 0;
    const timer = setInterval(() => {
      const el = document.getElementById(id);
      // Panels above can still be arriving and pushing it down, so it is brought back for a moment.
      if (el) {
        el.scrollIntoView({ block: "start" });
        settled += 1;
      }
      if (settled >= 8 || (tries += 1) >= 100) clearInterval(timer);
    }, 100);
    const stop = () => clearInterval(timer);
    window.addEventListener("wheel", stop, { once: true });
    window.addEventListener("touchstart", stop, { once: true });
    return () => {
      stop();
      window.removeEventListener("wheel", stop);
      window.removeEventListener("touchstart", stop);
    };
  }, [page, storageReady]);

  // D269: signing in to a workspace where setup was never started goes straight into setup.
  useEffect(() => {
    const db = dbRef.current;
    if (!freshSignIn || !storageReady || !db) return;
    const fresh = async () => {
      // D273: a new or cleared browser first takes the founder's own work back from Drive.
      if (safetyRef.current) {
        setNotice("Checking your Google Drive for saved work…");
        if (!(await googleArrived())) return null;
        setNotice(null);
      }
      return db.query<{ fresh: boolean }>(
        `select w.current_stage is null and not exists (select 1 from memberships m where m.workspace_id = w.id and m.data_notice_ack_at is not null) as fresh
           from workspaces w limit 1`,
      );
    };
    void fresh().then(async (r) => {
        if (!r?.rows[0]?.fresh) return;
        // The token does not survive the page load, so setup needs the address saved first.
        (await import("@/lib/setup/setup-address")).rememberTabAddress(tokenRef.current?.email);
        window.location.assign("/setup");
      });
  }, [freshSignIn, storageReady, googleArrived]);

  const onSample = useCallback(() => {
    setError(null);
    // BP-24 (D571): a visitor opens the sample in its own database; clearing it returns to sign-in.
    enterSampleSession("visitor");
    reloadForSample();
  }, []);

  const onBackupNow = useCallback(async () => {
    if (!managerRef.current || !(await withToken())) return;
    setNotice("Backing up…");
    let out: { ok: boolean };
    try {
      const manager = managerRef.current;
      const { withBackupLock } = await import("@/lib/backup/auto");
      if (launchNotes?.comparison && dbRef.current) {
        const { keepThisDevice } = await import("@/lib/recovery/launch");
        const { backupId, backupChanges } = launchNotes.comparison;
        await keepThisDevice(dbRef.current, { backupId, changeCounter: backupChanges }, nowMs());
        setLaunchNotes((prev) => (prev ? { ...prev, comparison: null } : prev));
      }
      out = await withBackupLock(() => manager.backupNow());
    } catch (e) {
      // The device's storage is full: nothing was written; say so plainly (ARCHITECTURE_V2_INTEGRITY §3).
      const { isQuotaExceededError } = await import("@/lib/db/client");
      const { QUOTA_MESSAGE } = await import("@/lib/db/write");
      setNotice(null);
      setLaunchNotes((prev) => ({ restored: null, hold: null, problem: null, paused: null, comparison: null, ...prev, alert: isQuotaExceededError(e) ? QUOTA_MESSAGE : "The backup couldn't start. Please try again." }));
      return;
    }
    await refreshChip();
    if (dbRef.current) {
      const { headerStatus } = await import("@/lib/recovery/launch");
      const h = await headerStatus(dbRef.current, { nowMs: nowMs() });
      setLaunchNotes((prev) => (prev || h.problem ? { restored: null, hold: null, paused: null, comparison: null, alert: null, ...prev, problem: h.problem } : prev));
    }
    setNotice(out.ok ? "Your work is backed up to your Google Drive." : "Backup didn't finish — see the status above.");
  }, [refreshChip, withToken, launchNotes]);

  const onDownload = useCallback(async () => {
    if (!dbRef.current) return;
    const blob = (await (dbRef.current.raw as { dump?: () => Promise<Blob> }).dump?.()) as Blob | undefined;
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "gtm-backup.pgdump";
    a.click();
    URL.revokeObjectURL(url);
    setNotice("Backup file downloaded.");
  }, []);

  const onRestoreList = useCallback(async () => {
    if (!managerRef.current || !(await withToken())) return;
    const { versionList } = await import("@/lib/app/versions-view");
    const v = await versionList(launchDepsRef.current, managerRef.current);
    setVersions(v.versions);
    if (v.message) setNotice(v.message);
  }, [withToken]);

  /** "Restore a version" (D273): what is here is copied to this device first, then the page reloads. */
  const onRestoreVersion = useCallback(async (v: BackupVersion) => {
    const db = dbRef.current;
    const deps = launchDepsRef.current;
    if (!db || !deps) return;
    setNotice("Bringing that version back…");
    const { restorePicked } = await import("@/lib/app/versions-view");
    const failed = await restorePicked({ ...deps, db }, v);
    if (failed) setNotice(failed);
  }, []);

  const onDisconnect = useCallback(() => {
    forgetFounder();
    setPhase("signed_out");
    setEmail(null);
    setName(null);
    setNotice("Google disconnected. Your local data is kept.");
  }, [forgetFounder]);

  // BP-23 (SEC-45): a fresh "Sign in with Google" click before export, deletion or a request.
  const onStepUp = useCallback(async (): Promise<boolean> => {
    const before = signedInAtRef.current;
    await onGoogle();
    return signedInAtRef.current !== null && signedInAtRef.current !== before;
  }, [onGoogle]);

  const onSaveNotif = useCallback(
    async (p: { digestTime: string; alsoEmailMe: boolean }) => {
      const db = dbRef.current;
      const ws = wsIdRef.current;
      if (!db || !ws || !notif) return { ok: false, message: "Your workspace is still opening. Try again in a moment." };
      const [{ saveNotifPrefs }, { nextDigestAt }] = await Promise.all([import("@/lib/notify/prefs"), import("@/lib/notify/digest")]);
      const prefs = { digestTime: p.digestTime, tz: notif.tz, alsoEmailMe: p.alsoEmailMe };
      const r = await saveNotifPrefs(db, { role: "owner", ws }, { ...prefs, idempotencyId: `notif.prefs:${nowMs()}` });
      if (!r.ok) return { ok: false, message: r.message };
      return { ok: true, message: "Saved.", nextLabel: digestLabel(nextDigestAt(prefs, nowMs()), prefs.tz) };
    },
    [notif],
  );
  // BP-33: a new client workspace on this device hands the Owner seat to the founder (pending).
  const onAgencySeatChanged = useCallback(async () => {
    const db = dbRef.current;
    const ws = wsIdRef.current;
    if (!db || !ws) return;
    const seat = await (await import("@/lib/shared/team")).ownerSeatContext(db, ws);
    setTeam((t) => ({ ...seat, sharingReady: t?.sharingReady ?? false }));
  }, []);

  const onSaveTypes = useCallback(async (input: { types?: Partial<Record<NotifType, boolean>>; pauseRealtime?: boolean }) => {
    const db = dbRef.current;
    const ws = wsIdRef.current;
    if (!db || !ws) return { ok: false as const, message: "Your workspace is still opening. Try again in a moment." };
    const { savePrefs } = await import("@/lib/notify/prefs");
    const now = nowMs();
    const r = await savePrefs(db, { role: "owner", ws }, { ...input, nowMs: now });
    if (!r.ok) return { ok: false as const, message: r.message };
    return { ok: true as const, prefs: livePause(r.data as TypePrefs, now) };
  }, []);

  const onSignOut = useCallback(() => {
    forgetFounder();
    setShowActivity(false);
    setEmail(null);
    setName(null);
    setNotice(null);
    setPhase("signed_out");
  }, [forgetFounder]);

  const onDelete = useCallback(async () => {
    const db = dbRef.current;
    const keep = keepRef.current;
    if (deleteText !== "DELETE" || !db || !keep) return;
    setNotice("Deleting…");
    const { deleteThisDevice } = await import("@/lib/app/delete-device-view");
    const out = await deleteThisDevice({ db, keep, e2e: !!cfgRef.current });
    if (!out.ok) {
      setNotice(out.message);
      return;
    }
    dbRef.current = null;
    forgetFounder();
    setPhase("signed_out");
    const done = "Everything on this device was deleted. Your Drive backups are untouched.";
    setNotice(done);
    // The page still holds the old, closed database: start again on an empty one.
    if (!cfgRef.current) (await import("@/lib/app/data-safety")).reloadWithNote(done);
  }, [deleteText, forgetFounder]);

  // BP-31 (SIGNIN.domain): turn the company sign-in rule on or off.
  const onSetDomain = useCallback(async (domain: string | null): Promise<SignInOutcome> => {
    const db = dbRef.current;
    const ws = wsIdRef.current;
    if (!db || !ws) return { ok: false, message: "Your workspace is still opening. Try again in a moment." };
    // D277: a remembered founder has no fresh Google identity yet, so ask from this click.
    if (!identityRef.current) await onGoogle();
    const identity = identityRef.current;
    if (domain !== null && !identity) return { ok: false, message: "Sign in with Google again, then turn this on." };
    const { setDomainRestriction } = await import("@/lib/auth/domain");
    const r = await setDomainRestriction(db, { role: "owner", ws }, {
      domain,
      currentIdentity: identity ?? { email: "", email_verified: false, hd: null },
    });
    if (!r.ok) return { ok: false, message: r.message };
    const saved = r.data?.domain ?? null;
    setSigninDomain(saved);
    return { ok: true, message: saved ? `Saved. Only accounts from ${saved} can sign in.` : "Saved. Any Google account can sign in." };
  }, [onGoogle]);

  const onSaveKey = useCallback(async () => {
    const db = dbRef.current;
    const store = keyStoreRef.current;
    const ws = wsIdRef.current;
    if (!db || !store || !ws || keyTesting.current) return;
    keyTesting.current = true;
    setKeyStatus("Testing your key…");
    try {
      const [{ connectKey }, { maskKey }] = await Promise.all([import("@/lib/ai/connect-key"), import("@/lib/ai/keystore")]);
      // The fake transport in e2e, the real one otherwise; the key is tested before it is kept (D265).
      const transport = cfgRef.current
        ? await import("@/lib/app/fakes-bridge").then((m) => () => m.fakeAnthropicTransport())
        : (await import("@/lib/ai/transport")).anthropicTransport;
      const r = await connectKey(db, store, { role: "owner", ws, actorId: null }, keyInput, { transport, nowMs, sleep: sleepMs });
      setKeyStatus(r.message);
      // An empty field tested the saved key again (D267), so its masked form stays as it is.
      if (r.saved && keyInput.trim()) {
        setKeyMasked(maskKey(keyInput.trim()));
        setKeyInput("");
      }
    } catch {
      setKeyStatus("Something went wrong while saving. Try again.");
    } finally {
      keyTesting.current = false;
    }
  }, [keyInput]);

  const onRemoveKey = useCallback(async () => {
    const db = dbRef.current;
    const store = keyStoreRef.current;
    const ws = wsIdRef.current;
    // A test in progress would save its key after the removal.
    if (!db || !store || !ws || keyTesting.current) return;
    const { removeKey } = await import("@/lib/ai/key-actions");
    const r = await removeKey(db, store, { role: "owner", ws, actorId: null });
    if (r.ok) {
      setKeyMasked(null);
      setKeyStatus("Key removed.");
    }
  }, []);

  const onSaveCap = useCallback(async () => {
    const db = dbRef.current;
    const ws = wsIdRef.current;
    if (!db || !ws) return;
    const [{ setDailyCap }, cv] = await Promise.all([import("@/lib/cost/actions"), import("@/lib/app/cost-view")]);
    const zone = cv.founderZone();
    const r = await setDailyCap(db, { role: "owner", ws, actorId: null }, { usd: capInput, nowMs: nowMs(), zone });
    if (!r.ok) {
      setCapError(r.message);
      setCapStatus(null);
      return;
    }
    setCapError(null);
    setCapStatus(r.message);
    setCapInput(r.capUsd.toFixed(2));
    setCostView(await cv.loadCostView(db, ws, nowMs(), zone));
  }, [capInput]);

  const onStartBulk = useCallback(async () => {
    const db = dbRef.current;
    const ws = wsIdRef.current;
    if (!db || !ws) return;
    const [{ startBulkRun }, cv] = await Promise.all([import("@/lib/cost/actions"), import("@/lib/app/cost-view")]);
    const r = await startBulkRun(db, { role: "owner", ws, actorId: null }, {
      accounts: bulkAccountsRef.current,
      nowMs: nowMs(),
      zone: cv.founderZone(),
    });
    setBulkEst(null);
    setBulkStatus(r.ok ? `Started: researching ${r.accepted} accounts.` : `Not started. ${r.message}`);
  }, []);

  const onCancelBulk = useCallback(async () => {
    const { cancelBulkEstimate } = await import("@/lib/cost/actions");
    cancelBulkEstimate();
    setBulkEst(null);
    setBulkStatus("Estimate closed. Nothing was spent.");
  }, []);

  const onAnswerQuestion = useCallback(
    async (choice: string) => {
      const db = dbRef.current;
      const ws = wsIdRef.current;
      if (!db || !ws || !question) return;
      const { answerQuestion } = await import("@/lib/jobs/questions");
      const r = await answerQuestion(db, { ws, id: question.id, choice });
      if (r.ok) {
        setAskStatus("Thanks — saved.");
        setQuestion(null);
      }
    },
    [question],
  );

  const refreshSending = useCallback(async () => {
    if (sendingRef.current) setSending(await sendingRef.current.state());
  }, []);

  /** Google's consent pop-up for Gmail (send + read), from the founder's click. Fake under e2e. */
  const askGoogleForGmail = useCallback(async (): Promise<{ resp: unknown; accountEmail: string | null }> => {
    const cfg = cfgRef.current;
    if (cfg) {
      const { fakeGmailConsent } = await import("@/lib/app/fakes-gmail");
      return { resp: fakeGmailConsent(cfg.gmail ?? "success"), accountEmail: cfg.email ?? "founder@example.com" };
    }
    // Ask for reply notifications from the same click (browsers require a user gesture).
    if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
    const { gmailConnectScopes } = await import("@/lib/mail/consent");
    const g = await requestGoogleToken(CLIENT_ID, gmailConnectScopes());
    return { resp: g.resp, accountEmail: g.accountEmail };
  }, []);

  const onConnectGmail = useCallback(async () => {
    const controller = sendingRef.current;
    if (!controller) return;
    setConnectError(null);
    setSendingBusy(true);
    try {
      const { resp, accountEmail } = await askGoogleForGmail();
      const r = await controller.connect(resp, accountEmail, founderAddress());
      if (!r.ok) {
        setConnectError(r.message);
        setConnectCode(r.code);
        return;
      }
      setConnectCode(null);
      holdGmail(r.token);
      await refreshSending();
      await controller.tick({ opening: true });
      await refreshSending();
    } finally {
      setSendingBusy(false);
    }
  }, [askGoogleForGmail, refreshSending, holdGmail, founderAddress]);

  const onSession = useCallback(async () => {
    const controller = sendingRef.current;
    if (!controller) return;
    setSessionError(null);
    setSendingBusy(true);
    try {
      // Google's browser sign-in lasts about an hour and renews only from a click: this one.
      const { needsRenewal } = await import("@/lib/auth/token");
      const current = gmailTokenRef.current;
      if (!current || needsRenewal(current, nowMs())) {
        const { resp, accountEmail } = await askGoogleForGmail();
        const renewed = await controller.renew(resp, accountEmail);
        if (!renewed.ok) {
          setSessionError(renewed.message);
          return;
        }
        holdGmail(renewed.token);
        await controller.tick({ opening: true });
      }
      const r = await controller.startSession();
      if (!r.ok) setSessionError(r.message);
    } finally {
      await refreshSending();
      setSendingBusy(false);
    }
  }, [askGoogleForGmail, refreshSending, holdGmail, founderAddress]);

  const onDecide = useCallback(
    async (sendId: string, choice: "sent" | "send_again") => {
      const controller = sendingRef.current;
      if (!controller) return;
      setSendingBusy(true);
      try {
        const r = await controller.decide(sendId, choice);
        if (!r.ok) setSessionError(r.message ?? "Try again in a minute.");
        await refreshSending();
      } finally {
        setSendingBusy(false);
      }
    },
    [refreshSending],
  );

  /** SEND.cap.lower: lower only; above the ramp or 30 is refused with the reason (GC-B1). */
  const onLimitSave = useCallback(async () => {
    const controller = sendingRef.current;
    if (!controller) return;
    setLimitError(null);
    setLimitStatus(null);
    const text = limitInput.trim();
    const cap = /^\d+$/.test(text) ? Number(text) : Number.NaN;
    if (!Number.isInteger(cap)) {
      setLimitError("Enter a whole number of emails a day, 0 or more.");
      return;
    }
    setSendingBusy(true);
    try {
      const r = await controller.lowerCap(cap);
      if (!r.ok) {
        setLimitError(r.message);
        return;
      }
      setLimitInput(String(r.cap));
      setLimitStatus(`Saved. Daily limit: ${r.cap} emails a day.`);
      await refreshSending();
    } finally {
      setSendingBusy(false);
    }
  }, [limitInput, refreshSending]);

  /** SEND.pause.mailbox (BP-12b): Settings -> Sending, after the confirmation. */
  const onPauseMailbox = useCallback(async () => {
    const controller = sendingRef.current;
    if (!controller) return;
    setSendingBusy(true);
    try {
      const r = await controller.pauseMailbox();
      setSessionError(r.ok ? null : r.message);
      await refreshSending();
    } finally {
      setSendingBusy(false);
    }
  }, [refreshSending]);

  const onCheckWatcher = useCallback(async () => {
    const controller = sendingRef.current;
    if (!controller) return;
    setSendingBusy(true);
    try {
      const r = await controller.checkWatcher();
      if ("error" in r) setWatcherResult(r.error);
      else setWatcherResult(r.running ? "Reply watcher running. Replies are spotted even while this tab is closed." : r.help);
      await refreshSending();
    } finally {
      setSendingBusy(false);
    }
  }, [refreshSending]);
  // --- BP-04b: shared helpers (setup steps now live in the wizard, src/lib/app/setup-view.ts) ---
  const idem = (label: string): string => `${label}:${crypto.randomUUID()}`;
  const ownerCtx = () => ({ role: "owner" as const, ws: wsIdRef.current ?? "", actorId: null });

  // --- BP-05a: Settings -> dedupe questions (DEDUPE.answer) ----------------------------------
  const onAnswerDedupe = async (questionId: string, same: boolean) => {
    const db = dbRef.current;
    const ws = wsIdRef.current;
    if (!db || !ws) return;
    const { answerDedupe, openDedupeQuestions } = await import("@/lib/research/accounts");
    const r = await answerDedupe(db, ownerCtx(), { questionId, same, idempotencyId: idem("dedupe") });
    if (!r.ok) {
      setDedupeStatus(r.message);
      return;
    }
    setDedupe(await openDedupeQuestions(db, ws));
    setDedupeStatus(same ? "Saved. They are now one record." : "Saved. They stay separate.");
  };

  // --- BP-04b: Settings -> Basics ------------------------------------------------------------
  const reloadBasics = async () => {
    const db = dbRef.current;
    const ws = wsIdRef.current;
    if (!db || !ws) return;
    const view = await (await import("@/lib/app/stage-view")).loadBasicsView(db, ws);
    setBasics(view.config);
    setPlain(view.plain);
  };
  const basicsHandlers: BasicsHandlers = {
    preview: async (to) => {
      const db = dbRef.current;
      const ws = wsIdRef.current;
      if (!db || !ws) return [];
      return (await (await import("@/lib/stage/actions")).previewSwitch(db, ws, to)).changes;
    },
    switchTo: async (to): Promise<SaveOutcome> => {
      const db = dbRef.current;
      if (!db) return { ok: false, message: "Still loading. Try again." };
      const { switchStage, stageName } = await import("@/lib/stage/actions");
      const r = await switchStage(db, ownerCtx(), { to, idempotencyId: idem("switch") });
      if (!r.ok) return { ok: false, message: r.message };
      await reloadBasics();
      return { ok: true, message: `Switched to ${stageName(to)}. Saved.` };
    },
    save: async (edit): Promise<SaveOutcome> => {
      const db = dbRef.current;
      if (!db) return { ok: false, message: "Still loading. Try again." };
      const r = await (await import("@/lib/stage/actions")).saveDefaults(db, ownerCtx(), { edit, idempotencyId: idem("defaults") });
      if (!r.ok) return { ok: false, message: r.message };
      await reloadBasics();
      return { ok: true, message: `Saved as version ${r.data?.version ?? ""}.` };
    },
    undo: async (): Promise<SaveOutcome> => {
      const db = dbRef.current;
      if (!db) return { ok: false, message: "Still loading. Try again." };
      const r = await (await import("@/lib/stage/actions")).undoDefaults(db, ownerCtx(), { idempotencyId: idem("undo") });
      if (!r.ok) return { ok: false, message: r.message };
      await reloadBasics();
      return { ok: true, message: "Undone. The earlier values are back." };
    },
    setPlain: async (on): Promise<SaveOutcome> => {
      const db = dbRef.current;
      if (!db) return { ok: false, message: "Still loading. Try again." };
      const r = await (await import("@/lib/stage/actions")).setPlainLanguage(db, ownerCtx(), { on, idempotencyId: idem("plain") });
      if (!r.ok) return { ok: false, message: r.message };
      setPlain(on);
      return { ok: true, message: "Saved." };
    },
    announce: setSettingsStatus,
  };

  // --- BP-04b: Today (agent card, Help, blockers) --------------------------------------------
  // The card closes once the seen flag is saved, so a reload right after "Got it" never shows it
  // again (D359); if saving fails it still closes, and shows again on the next visit.
  // BP-16 reloads after a booking action.
  const reloadBooking = async () => {
    if (!dbRef.current) return;
    const bv = await import("@/lib/app/booking-view");
    setBookingView(await bv.loadBookingSettings(dbRef.current, wsIdRef.current ?? "", nowMs(), ZONE));
  };
  const reloadMeetings = async () => {
    if (!dbRef.current) return;
    const bv = await import("@/lib/app/booking-view");
    setMeetingsToCheck(await bv.loadMeetingsToCheck(dbRef.current, wsIdRef.current ?? "", ZONE));
  };
  const reloadAccountMeetings = async () => {
    if (!dbRef.current || !accountMeetings) return;
    const bv = await import("@/lib/app/booking-view");
    setAccountMeetings({ id: accountMeetings.id, lines: await bv.loadAccountMeetings(dbRef.current, wsIdRef.current ?? "", accountMeetings.id, ZONE) });
  };

  const onCardOk = async () => {
    const db = dbRef.current;
    if (!db || today?.agentCardSeen) {
      setCardOpen(false); // reopened from Help: nothing to save
      return;
    }
    const r = await (await import("@/lib/stage/actions")).markAgentCardSeen(db, ownerCtx(), { idempotencyId: idem("card") });
    if (r.ok) setToday((t) => (t ? { ...t, agentCardSeen: true } : t));
    setCardOpen(false);
  };

  const reloadToday = async () => {
    const db = dbRef.current;
    const ws = wsIdRef.current;
    if (!db || !ws) return;
    const hasKey = (await keyStoreRef.current?.has()) ?? false;
    setToday(await (await import("@/lib/app/stage-view")).loadTodayView(db, ws, hasKey));
  };

  const onBlocker = async (id: BlockerId) => {
    setBlockerBusy(id);
    try {
      if (id === "backup") {
        if (!managerRef.current) return;
        setNotice("Backing up…");
        const out = await managerRef.current.backupNow();
        await refreshChip();
        if (!out.ok) {
          setBlockerFailed((f) => ({ ...f, backup: "The backup didn't finish. Check that you're signed in to Google." }));
          setNotice("Backup didn't finish.");
          return;
        }
        setBlockerFailed((f) => ({ ...f, backup: undefined }));
        setNotice("Your work is backed up to your Google Drive.");
      } else if (id === "gmail") {
        // The same consent and connect as Settings -> Sending (BP-03e, GMAIL.connect).
        const controller = sendingRef.current;
        if (!controller) return;
        const { resp, accountEmail } = await askGoogleForGmail();
        const r = await controller.connect(resp, accountEmail, founderAddress());
        if (!r.ok) {
          setBlockerFailed((f) => ({ ...f, gmail: r.message }));
          setNotice("Gmail isn't connected.");
          return;
        }
        holdGmail(r.token);
        setBlockerFailed((f) => ({ ...f, gmail: undefined }));
        await refreshSending();
        setNotice("Gmail connected.");
      }
      await reloadToday();
    } finally {
      setBlockerBusy(null);
    }
  };

  const approverEmail = googleLive ? email : null;
  const confirmBar = phase === "connected" && !googleLive ? <ConfirmGoogle onConfirm={() => void onGoogle()} error={error} /> : null;

  if (moved) {
    return <MoveScreen permanent={permanentOrigin} />;
  }

  if (page === "setup") {
    return <SetupPage outlookApi={outlookApi} ready={ready} setup={setup} team={team} approverDone={approverDone} dbRef={dbRef} setApproverDone={setApproverDone} />;
  }

  if (page === "settings") {
    return <SettingsPage driveRef={driveRef} sample={!!sample} signedIn={phase === "connected"} icpEdit={icpEdit} setSettingsStatus={setSettingsStatus} outlookApi={outlookApi} team={team} teamWs={teamWs} setShowActivity={setShowActivity} onSignOut={onSignOut} name={name} chip={chip} onBackupNow={onBackupNow} launchNotes={launchNotes} teamSection={teamSection} ready={ready} dbRef={dbRef} agencyEnv={agencyEnv} laterSection={laterSection} wsIdRef={wsIdRef} enrichDeps={enrichDeps} basics={basics} plain={plain} basicsHandlers={basicsHandlers} signinDomain={signinDomain} onSetDomain={onSetDomain} notif={notif} onSaveNotif={onSaveNotif} typePrefs={typePrefs} onSaveTypes={onSaveTypes} showWhere={showWhere} setShowWhere={setShowWhere} purgeLine={purgeLine} ownerCtx={ownerCtx} keyMasked={keyMasked} keyStatus={keyStatus} keyHelp={keyHelp} keyInput={keyInput} setKeyInput={setKeyInput} onSaveKey={onSaveKey} onRemoveKey={onRemoveKey} setKeyHelp={setKeyHelp} cfgRef={cfgRef} question={question} askStatus={askStatus} onAnswerQuestion={onAnswerQuestion} dedupe={dedupe} dedupeStatus={dedupeStatus} onAnswerDedupe={onAnswerDedupe} costView={costView} capInput={capInput} capError={capError} capStatus={capStatus} setCapInput={setCapInput} onSaveCap={onSaveCap} sending={sending} connectError={connectError} connectCode={connectCode} sessionError={sessionError} showCapture={showCapture} watcherResult={watcherResult} sendingBusy={sendingBusy} onConnectGmail={onConnectGmail} setShowCapture={setShowCapture} onSession={onSession} onDecide={onDecide} onCheckWatcher={onCheckWatcher} limitInput={limitInput} limitError={limitError} limitStatus={limitStatus} setLimitInput={setLimitInput} onLimitSave={onLimitSave} onPauseMailbox={onPauseMailbox} accountsWs={accountsWs} bookingView={bookingView} gmailTokenRef={gmailTokenRef} sendingRef={sendingRef} reloadBooking={reloadBooking} settingsStatus={settingsStatus} showActivity={showActivity} />;
  }

  if (page === "linkedin") {
    return <LinkedInPage setShowActivity={setShowActivity} onSignOut={onSignOut} name={name} chip={chip} onBackupNow={onBackupNow} ready={ready} accountsWs={accountsWs} dbRef={dbRef} liBridge={liBridge} showActivity={showActivity} />;
  }


  if (page === "meetings") {
    return <MeetingsPage setShowActivity={setShowActivity} onSignOut={onSignOut} name={name} chip={chip} onBackupNow={onBackupNow} ready={ready} meetingsWs={meetingsWs} dbRef={dbRef} meetingsDeps={meetingsDeps} meetingsRefresh={meetingsRefresh} showActivity={showActivity} />;
  }

  if (page === "accounts" || page === "account") {
    return <AccountsPage woken={woken} team={team} teamWs={teamWs} setShowActivity={setShowActivity} onSignOut={onSignOut} name={name} chip={chip} onBackupNow={onBackupNow} launchNotes={launchNotes} page={page} ready={ready} accountsWs={accountsWs} dbRef={dbRef} accountsInitial={accountsInitial} enrichDeps={enrichDeps} teammates={teammates} ownerCtx={ownerCtx} email={approverEmail} confirmBar={confirmBar} wsIdRef={wsIdRef} cfgRef={cfgRef} accountId={accountId} accountName={accountName} accountMeetings={accountMeetings} reloadAccountMeetings={reloadAccountMeetings} showActivity={showActivity} />;
  }

  if (page === "signoff") {
    // The guest's page: no workspace, no navigation; Drive's sharing decides who can open it.
    return <SignoffPage ready={ready} agencyEnv={agencyEnv} />;
  }

  if (page === "agency" || page === "billing") {
    return <AgencyPage team={team} teamWs={teamWs} setShowActivity={setShowActivity} onSignOut={onSignOut} name={name} chip={chip} onBackupNow={onBackupNow} ready={ready} dbRef={dbRef} page={page} agencyEnv={agencyEnv} onAgencySeatChanged={onAgencySeatChanged} showActivity={showActivity} />;
  }

  // BP-15: one reply's card (`/replies?id=`), e.g. from an alert; the same section as Today.
  if (page === "replies") {
    return <RepliesPage googleLive={googleLive} confirmBar={confirmBar} setShowActivity={setShowActivity} onSignOut={onSignOut} name={name} chip={chip} onBackupNow={onBackupNow} ready={ready} dbRef={dbRef} wsIdRef={wsIdRef} keyStoreRef={keyStoreRef} cfgRef={cfgRef} showActivity={showActivity} role={team?.ctx.role ?? "owner"} />;
  }

  if (page === "bulk") {
    return <BulkPage bulkEst={bulkEst} onStartBulk={onStartBulk} onCancelBulk={onCancelBulk} bulkStatus={bulkStatus} />;
  }

  if (page === "data" && wsDeleted) {
    return (
      <main>
        <h1 className="sr-only">Sign in</h1>
        <p role="status" className="notice wrap">
          Deleted — only the do-not-email list was kept, so nobody who opted out is ever contacted again.
        </p>
        <SignIn onGoogle={onGoogle} onSample={onSample} error={error} adminGuide={adminGuide} clientId={CLIENT_ID} />
      </main>
    );
  }

  if (page === "data") {
    const dataPage = <DataPage sample={!!sample} chip={chip} onBackupNow={onBackupNow} launchNotes={launchNotes} email={email} ready={ready} onDownload={onDownload} onRestoreList={onRestoreList} onRestoreVersion={onRestoreVersion} onDisconnect={onDisconnect} versions={versions} deviceDeleteOpen={deviceDeleteOpen} setDeviceDeleteOpen={setDeviceDeleteOpen} deleteText={deleteText} setDeleteText={setDeleteText} onDelete={onDelete} notice={notice} rights={rights} onStepUp={onStepUp} fromSetup={fromSetup} />;
    // D249: signed in, Your data sits in the app like the other screens (rail, Settings marked);
    // from setup it stays a page of its own, so setup's single path is kept.
    if (!email || fromSetup) return dataPage;
    return (
      <div className="shell">
        <Rail
          role="owner"
          current="settings"
          workspace={WORKSPACE}
          roleBadge="Owner"
          workspaces={[WORKSPACE]}
          onActivity={() => setShowActivity((v) => !v)}
          onSignOut={onSignOut}
        />
        <div className="shell-body">
          {dataPage}
          {showActivity ? <ActivityLog entries={[]} /> : null}
          <TabBar role="owner" current="settings" />
        </div>
      </div>
    );
  }

  if (phase === "loading") {
    return (
      <main>
        <h1 className="sr-only">Today</h1>
        {loading ?? <StatusLine message="Loading your workspace…" />}
      </main>
    );
  }

  if (phase === "signed_out") {
    return (
      <main>
        <h1 className="sr-only">Sign in</h1>
        <SignIn onGoogle={onGoogle} onSample={onSample} error={error} adminGuide={adminGuide} clientId={CLIENT_ID} />
      </main>
    );
  }

  // Connected: the full shell.
  return (
    <div className="shell">
      <Rail
        role="owner"
        current="today"
        workspace={WORKSPACE}
        roleBadge={team ? ROLE_WORD[team.ctx.role] : "Owner"}
        workspaces={[WORKSPACE]}
        teamWorkspaces={teamWs}
        onActivity={() => setShowActivity((v) => !v)}
        onSignOut={onSignOut}
      />
      <div className="shell-body">
        <header className="appbar">
          <span className="appbar-name wrap">{name}</span>
          <div className="appbar-tools">
            <SearchButton />
            <StatusChip status={chip} onFix={onBackupNow} />
            <div className="help-wrap">
              <button
                type="button"
                className="btn"
                data-contract="HELP.agentcard"
                aria-expanded={helpOpen}
                aria-controls="help-menu"
                onClick={() => setHelpOpen((o) => !o)}
              >
                Help
              </button>
              <div id="help-menu" className="help-menu" hidden={!helpOpen}>
                <button
                  type="button"
                  className="btn"
                  data-contract="HELP.agentcard"
                  onClick={() => {
                    setHelpOpen(false);
                    setCardOpen(true);
                  }}
                >
                  What the agent does
                </button>
              </div>
            </div>
          </div>
        </header>
        <LaunchNotes view={launchNotes} />
        <main>
          <h1 className="sr-only">Today</h1>
          {team?.ctx.role === "viewer" ? (
            <p className="notice wrap">View-only: you can see each account&rsquo;s reasons, stage and outcomes. Draft and reply text stay private.</p>
          ) : null}
          <div className="today-head">
            {storageReady && dbRef.current && wsIdRef.current ? (
              <TodayHeader db={dbRef.current} ws={wsIdRef.current} nowMs={nowMs} zone={ZONE} />
            ) : null}
            {ready && dbRef.current && wsIdRef.current ? <TipCard db={dbRef.current} ws={wsIdRef.current} /> : null}
          </div>
          {cardOpen ? <AgentCard onOk={onCardOk} /> : null}
          {today && !sample ? (
            <BlockersPanel blockers={today.blockers} failed={blockerFailed} busy={blockerBusy} onAction={onBlocker} sendItems={sendBlockerItems} />
          ) : null}
          <section aria-label="Needs you" className="needs">
            <h2 id="needs-you-h">Needs you</h2>
            <div className="needs-strip">
              {ready && accountsWs && dbRef.current ? <LinkedInCell db={dbRef.current} ws={accountsWs} nowMs={nowMs} onCount={setLiCount} /> : null}
              {dbRef.current && wsIdRef.current ? (
                <RepliesSection
                  signedIn={googleLive}
                  db={dbRef.current}
                  ws={wsIdRef.current}
                  zone={ZONE}
                  getKey={async () => (await keyStoreRef.current?.get()) ?? null}
                  e2e={cfgRef.current}
                  onCount={setReplyCount}
                  openParam="reply"
                  readOnly={team?.ctx.role === "viewer"}
                  role={team?.ctx.role ?? "owner"}
                />
              ) : null}
              {storageReady && dbRef.current && wsIdRef.current ? <Next24hCell db={dbRef.current} ws={wsIdRef.current} nowMs={nowMs} zone={ZONE} /> : null}
              {dbRef.current && wsIdRef.current ? <NeedsYou db={dbRef.current} ws={wsIdRef.current} nowMs={nowMs} repliesFirst={replyCount > 0} readOnly={team?.ctx.role === "viewer"} /> : null}
              {storageReady && dbRef.current && wsIdRef.current ? <FollowUps db={dbRef.current} ws={wsIdRef.current} page="home" zone={ZONE} nowMs={nowMs} /> : null}
              {replyCount === 0 && liCount === 0 ? (
                <div className="needs-cell needs-cell-clear">
                  <p className="empty-status">All clear</p>
                  <p className="wrap">New replies and approvals will appear here.</p>
                </div>
              ) : null}
            </div>
          </section>
          {sending?.unconfirmed.map((u) => (
            <UnconfirmedSendCard key={u.id} send={u} busy={sendingBusy} onDecide={onDecide} level={2} />
          ))}
          {(sending?.unconfirmed.length ?? 0) > 0 && sessionError ? (
            <p role="alert" className="wrap">
              {sessionError}
            </p>
          ) : null}
          {confirmBar}
          {manual && team?.ctx.role !== "viewer" ? <ManualToday api={manual.api} initial={manual.view} /> : null}
          {storageReady && dbRef.current && wsIdRef.current && team?.ctx.role !== "viewer" ? <TodayAsks db={dbRef.current} ws={wsIdRef.current} nowMs={nowMs} /> : null}
          {ready && dbRef.current && wsIdRef.current && team?.ctx.role !== "viewer" ? <ReviewHelpers db={dbRef.current} ws={wsIdRef.current} /> : null}
          {storageReady && dbRef.current && wsIdRef.current && (!team || team.ctx.role === "owner") ? (
            <ReviewDeck
              db={dbRef.current}
              ws={wsIdRef.current}
              ctx={ownerCtx()}
              nowMs={nowMs}
              session={approverEmail ? { signedIn: true, email: approverEmail } : null}
              approveFails={cfgRef.current?.approveFails}
            />
          ) : null}
          {storageReady && dbRef.current && wsIdRef.current && team && (team.ctx.role === "admin" || team.ctx.role === "member") ? (
            <TeamDrafts db={dbRef.current} ctx={team.ctx} flags={cfgRef.current?.agency?.complianceReviewer ? ["compliance_reviewer"] : []} nowMs={nowMs} />
          ) : null}
          {storageReady && dbRef.current && wsIdRef.current && team?.ctx.role !== "viewer" ? <StageQuestions db={dbRef.current} ws={wsIdRef.current} ctx={ownerCtx()} nowMs={nowMs} /> : null}
          {meetingsToCheck && dbRef.current && team?.ctx.role !== "viewer" ? (
            <MeetingsToCheckPanel
              db={dbRef.current}
              ctx={{ role: "owner", ws: wsIdRef.current ?? "", actorId: null }}
              data={meetingsToCheck}
              onChanged={() => void reloadMeetings()}
            />
          ) : null}
          {storageReady && firstValueApi ? <FirstValue api={firstValueApi} onContinue={() => window.location.assign("/setup")} /> : null}
          {dealsAttention.length ? (
            <section aria-labelledby="deals-attention-h">
              <h2 id="deals-attention-h">Deals that need attention</h2>
              <ul className="plain-list">
                {dealsAttention.map((d) => (
                  <li key={d.dealId} className="wrap">
                    <NameText text={d.company} /> · {d.stage} · {d.reason}{" "}
                    <a href={d.link} data-contract="SLIP.action">
                      Suggest next step
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {ready && dbRef.current && wsIdRef.current && !sample && team?.ctx.role !== "viewer" ? <GuidePanel db={dbRef.current} ws={wsIdRef.current} /> : null}
          {today && !sample && team?.ctx.role !== "viewer" ? (
            <SendControls
              getDb={() => dbRef.current}
              getWs={() => wsIdRef.current ?? ""}
              nowMs={nowMs}
              getOperator={() => sendingRef.current?.operatorCheck() ?? null}
              deviceId={DEVICE_ID}
              getDrive={() => driveRef.current}
              getSession={() => (approverEmail ? { signedIn: true, email: approverEmail } : null)}
              confirmSequenceId={confirmSequenceId}
              refreshKey={sending}
            />
          ) : null}
          {storageReady && dbRef.current && wsIdRef.current ? <NotificationsList db={dbRef.current} ws={wsIdRef.current} ctx={ownerCtx()} /> : null}
          {/* D225: mounts with the panels above it (storageReady), so its Keep/Undo never move
              under the pointer when those panels load after it. */}
          {storageReady && dbRef.current && wsIdRef.current ? (
            <LastWeekCard
              db={dbRef.current}
              ws={wsIdRef.current}
              role={team?.ctx.role ?? "owner"}
              nowMs={nowMs}
              zone={ZONE}
              force={cfgRef.current?.learning === "last_week"}
            />
          ) : null}
          <footer className="status-strip">
            <p className="wrap">Nothing sends until you approve each account&rsquo;s {term("sequence", plain ? "plain" : "default")}.</p>
            <p className="wrap">
              <a href="/data">Where your data lives</a>
            </p>
            <ReportProblem
              getDb={() => dbRef.current}
              getWs={() => wsIdRef.current}
              version={APP_VERSION}
              redactNames={[name, email].filter((v): v is string => !!v)}
            />
          </footer>
          {showActivity ? <ActivityLog entries={[]} /> : null}
          {notice ? <StatusLine message={notice} /> : null}
        </main>
        <TabBar role="owner" current="today" />
      </div>
    </div>
  );
}

/** "Tue, Dec 8 at 7:15 AM" in the founder's zone (BP-23 digest). */
/** "Your data": the last 12-month clean-up and how many people it removed. */
function purgeText(lp: { atMs: number; removed: number } | null, tz: string): string {
  const rule = "People with no reply, meeting or open deal are removed 12 months after they were first collected.";
  if (!lp) return rule;
  const n = lp.removed;
  return `${rule} Last clean-up: ${digestLabel(lp.atMs, tz)}, ${n} ${n === 1 ? "person" : "people"} removed.`;
}

/** A pause that has already ended shows as not paused. */
function livePause(p: TypePrefs, now: number): TypePrefs {
  return p.pauseRealtimeUntilMs !== null && p.pauseRealtimeUntilMs <= now ? { ...p, pauseRealtimeUntilMs: null } : p;
}

function digestLabel(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    .format(ms)
    .replace(/, (\d{1,2}:\d{2})/, " at $1");
}
