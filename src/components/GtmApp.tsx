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
import { useCallback, useEffect, useRef, useState } from "react";
import { nowMs } from "@/lib/clock";
import { interpretTokenResponse } from "@/lib/auth/signin";
import { SIGNIN_SCOPES, SIGNIN_REQUEST_SCOPES } from "@/lib/auth/scopes";
import { requestGoogleToken } from "@/lib/auth/gis";
import { browserTokenChannel, SharedToken } from "@/lib/auth/token-channel";
import type { GoogleToken } from "@/lib/auth/token";
import type { BackupManager } from "@/lib/backup/manager";
import type { DriveTransport } from "@/lib/backup/drive";
import type { ChipStatus } from "@/lib/backup/chip";
import type { Db } from "@/lib/db/open";
import { readE2EConfig, fakeSignInResponse, fakeDriveTransport, type E2EConfig, applyDrillClock } from "@/lib/app/fakes-bridge";
import { registerRealProviders, setRealProvidersDb, setRealSendGateDeps } from "@/lib/contracts/providers-real";
import type { LaunchNotesView } from "./LaunchNotes";
import { StatusChip } from "./StatusChip";
import { SignIn } from "./SignIn";
import { Rail } from "./ds/Rail";
import { TabBar } from "./ds/TabBar";
import { ActivityLog } from "./ds/ActivityLog";
import { StatusLine } from "./ds/StatusLine";
import { NameText } from "./ds/NameText";
import { MoveScreen } from "./ds/MoveScreen";
import { AiKeyPanel } from "./ds/AiKeyPanel";
import { AgentQuestion } from "./ds/AgentQuestion";
import { CostPanel, type CostView } from "./ds/CostPanel";
import { BulkEstimate, type BulkEstimateView } from "./ds/BulkEstimate";
import type { KeyStore, KvBackend } from "@/lib/ai/keystore";
import type { FirstValueApi } from "@/lib/app/first-value-view";
import type { MeetingsDeps } from "@/lib/app/meetings-view";
import dynamic from "next/dynamic";
import type { SendingController, SendingState } from "@/lib/app/sending";
import type { TodayView } from "@/lib/app/stage-view";
import type { ActiveConfig } from "@/lib/stage/config";
import type { BlockerId } from "@/lib/setup/blockers";
import type { AccountsInitial } from "@/lib/app/accounts-initial";
import { recallAccountName } from "@/lib/accounts/session-memory";
import { term } from "@/lib/ui/terms";
import { AgentCard } from "./today/AgentCard";
import { BlockersPanel } from "./today/BlockersPanel";
import type { BasicsHandlers, SaveOutcome } from "./settings/BasicsPanel";
import type { GoogleIdentity } from "@/lib/auth/domain";
import type { SignInOutcome } from "./settings/SignInPanel";
import { DataLocationList } from "./DataLocationList";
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
import { DedupeQuestions, type DedupeQuestion } from "./ds/DedupeQuestions";
import { sampleEntry, enterSampleSession, reloadForSample, setActiveSampleDb, takeSampleClear, type SampleEntry } from "@/lib/sample/browser";
import { setAppMode } from "@/lib/auth/mode";
import { CMDK_EVENT } from "@/lib/cmdk/event";
import type { ManualApi, ManualView } from "@/lib/app/manual-view";
import type { BookingSettingsView, MeetingsToCheck, AccountMeetingLine } from "@/lib/app/booking-view";

// Contracts wave (D203): home prompts register their real modules; the rest stay fail-closed.
registerRealProviders();

type Phase = "loading" | "signed_out" | "sample" | "connected";

interface OpenQuestion {
  id: string;
  question: string;
  options: { id: string; label: string }[];
}

// Settings -> Sending pulls the mail library (Reply watcher script, consent rules), so it loads on
// demand and stays out of the first-load bundle (UI-92 performance budget).
// BP-24 extras load on their own so first-load JS stays inside the 200 KB budget.
const SampleBanner = dynamic(() => import("./extras/SampleBanner").then((m) => m.SampleBanner), { ssr: false });
const CommandMenu = dynamic(() => import("./extras/CommandMenu").then((m) => m.CommandMenu), { ssr: false });
const GuidePanel = dynamic(() => import("./extras/TodayExtras").then((m) => m.GuidePanel), { ssr: false });
const TipCard = dynamic(() => import("./extras/TodayExtras").then((m) => m.TipCard), { ssr: false });
const ReviewHelpers = dynamic(() => import("./extras/TodayExtras").then((m) => m.ReviewHelpers), { ssr: false });
const SampleSettings = dynamic(() => import("./extras/SampleSettings").then((m) => m.SampleSettings), { ssr: false });
const SendingPanel = dynamic(() => import("./ds/SendingPanel").then((m) => m.SendingPanel), { ssr: false });
const UnconfirmedSendCard = dynamic(() => import("./ds/SendingPanel").then((m) => m.UnconfirmedSendCard), { ssr: false });
// BP-09b "Report a problem" (HELP.report): the dialog and the report library load on demand.
// BP-05b: Accounts loads on demand, so other routes never carry it (UI-92).
// BP-14: the LinkedIn helper (list, Today cell, Settings → LinkedIn), loaded on demand (UI-92).
const LinkedInScreen = dynamic(() => import("./linkedin/LinkedInScreen").then((m) => m.LinkedInScreen), { ssr: false });
const LinkedInCell = dynamic(() => import("./linkedin/LinkedInCell").then((m) => m.LinkedInCell), { ssr: false });
const LinkedInSettings = dynamic(() => import("./linkedin/LinkedInSettings").then((m) => m.LinkedInSettings), { ssr: false });
// UI-92: panels that only show on Settings, Data or after launch load on demand.
const LaunchNotes = dynamic(() => import("./LaunchNotes").then((m) => m.LaunchNotes), { ssr: false });
const NotificationTogglesPanel = dynamic(() => import("./settings/NotificationTogglesPanel").then((m) => m.NotificationTogglesPanel), { ssr: false });
const NotificationsPanel = dynamic(() => import("./settings/NotificationsPanel").then((m) => m.NotificationsPanel), { ssr: false });
const RightsPanel = dynamic(() => import("./data/RightsPanel").then((m) => m.RightsPanel), { ssr: false });
const AccountsScreen = dynamic(() => import("./accounts/AccountsScreen").then((m) => m.AccountsScreen), { ssr: false });
// BP-19: the Last week card (Today) and Settings -> North star load on demand (UI-92).
const LastWeekCard = dynamic(() => import("./learning/LastWeekCard").then((m) => m.LastWeekCard), { ssr: false });
const NorthStarSettings = dynamic(() => import("./learning/NorthStarSettings").then((m) => m.NorthStarSettings), { ssr: false });
const ReportProblem = dynamic(() => import("./ds/ReportProblem").then((m) => m.ReportProblem), { ssr: false });
// The setup wizard (BP-04a/04b) and Settings -> Basics (BP-04b) show on their own pages only, so
// they load on demand and stay out of Today's first-load bundle (UI-92, D358).
// BP-12b send controls load on demand (UI-92).
const SendControls = dynamic(() => import("./send/SendControls").then((m) => m.SendControls), { ssr: false });
const AccountScreen = dynamic(() => import("./accounts/AccountScreen").then((m) => m.AccountScreen), { ssr: false });
const DraftPanel = dynamic(() => import("./drafts/DraftPanel").then((m) => m.DraftPanel), { ssr: false });
const VoicePanel = dynamic(() => import("./voice/VoicePanel").then((m) => m.VoicePanel), { ssr: false });
const SetupWizard = dynamic(() => import("./setup/SetupWizard").then((m) => m.SetupWizard), { ssr: false });
const DataSourcesPanel = dynamic(() => import("./later/LaterPanels").then((m) => m.DataSourcesPanel), { ssr: false });
const RecordingSettingPanel = dynamic(() => import("./later/LaterPanels").then((m) => m.RecordingSettingPanel), { ssr: false });
const TeamSettings = dynamic(() => import("./team/TeamSettings").then((m) => m.TeamSettings), { ssr: false });
const ApproverStep = dynamic(() => import("./team/ApproverStep").then((m) => m.ApproverStep), { ssr: false });
const AgencyHome = dynamic(() => import("./agency/AgencyScreens").then((m) => m.AgencyHome), { ssr: false });
const AgencyBilling = dynamic(() => import("./agency/AgencyScreens").then((m) => m.AgencyBilling), { ssr: false });
const SignoffGuest = dynamic(() => import("./agency/AgencyScreens").then((m) => m.SignoffGuest), { ssr: false });
const SignoffSettings = dynamic(() => import("./agency/AgencyScreens").then((m) => m.SignoffSettings), { ssr: false });
const ClientViewSettings = dynamic(() => import("./agency/AgencyScreens").then((m) => m.ClientViewSettings), { ssr: false });
const ComplianceToggle = dynamic(() => import("./agency/AgencyScreens").then((m) => m.ComplianceToggle), { ssr: false });
const ManualToday = dynamic(() => import("./today/ManualToday").then((m) => m.ManualToday), { ssr: false });
const SignInPanel = dynamic(() => import("./settings/SignInPanel").then((m) => m.SignInPanel), { ssr: false });
const BasicsPanel = dynamic(() => import("./settings/BasicsPanel").then((m) => m.BasicsPanel), { ssr: false });
// BP-15: replies on Today and "Sort replies with AI" in Settings load on demand (UI-92).
const RepliesSection = dynamic(() => import("./replies/RepliesSection").then((m) => m.RepliesSection), { ssr: false });
const AiSortingSetting = dynamic(() => import("./replies/AiSortingSetting").then((m) => m.AiSortingSetting), { ssr: false });
// BP-16 booking screens load on demand (UI-92).
const BookingPanel = dynamic(() => import("./booking/BookingPanels").then((m) => m.BookingPanel), { ssr: false });
const MeetingsToCheckPanel = dynamic(() => import("./booking/BookingPanels").then((m) => m.MeetingsToCheckPanel), { ssr: false });
const BookedButton = dynamic(() => import("./booking/BookingPanels").then((m) => m.BookedButton), { ssr: false });
const MeetingsScreen = dynamic(() => import("./meetings/MeetingsScreen").then((m) => m.MeetingsScreen), { ssr: false });
// BP-08: the review deck and keyboard settings load on demand (UI-92 first-load budget).
const KeysPanel = dynamic(() => import("./settings/KeysPanel").then((m) => m.KeysPanel), { ssr: false });
const NeedsYou = dynamic(() => import("./today/NeedsYou").then((m) => m.NeedsYou), {
  ssr: false,
  loading: () => <p className="empty-status">All clear</p>,
});
const StageQuestions = dynamic(() => import("./approval/StageQuestions").then((m) => m.StageQuestions), { ssr: false });
const NotificationsList = dynamic(() => import("./approval/NotificationsList").then((m) => m.NotificationsList), { ssr: false });
const BulkApprove = dynamic(() => import("./approval/BulkApprove").then((m) => m.BulkApprove), { ssr: false });
const TodayAsks = dynamic(() => import("./today/TodayAsks").then((m) => m.TodayAsks), { ssr: false });
const FirstValue = dynamic(() => import("./setup/FirstValue").then((m) => m.FirstValue), { ssr: false });
const ReviewDeck = dynamic(() => import("./queue/ReviewDeck").then((m) => m.ReviewDeck), { ssr: false });
const APP_VERSION = process.env.NEXT_PUBLIC_APP_VERSION || "development build";

const APP_ENV = process.env.NEXT_PUBLIC_APP_ENV;
const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID ?? "";
const ROLE_WORD = { owner: "Owner", admin: "Admin", member: "Member", viewer: "Viewer" } as const;
const WORKSPACE = "Lane"; // v1: one founder/workspace (D118)
const sleepMs = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const ZONE = typeof Intl !== "undefined" ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";
const DEVICE_ID = "this-device";
/** Reply check cadence while Settings is open (GC-J1: healthy needs a good check < 5 min old). */
const TICK_MS = 60_000;

/**
 * Loads the learning code before data-storage="ready" (BP-19). Only the engine modules and the
 * Today card: preloading the Accounts or Settings panels alongside their own dynamic screen left
 * WebKit never finishing storage opening in CI.
 */
async function preloadLearning(page: string): Promise<void> {
  const parts: Promise<unknown>[] = [import("@/lib/security/alerts"), import("@/lib/learning/weekly"), import("@/lib/stage/config")];
  if (page === "home") parts.push(import("./learning/LastWeekCard"), import("@/lib/app/learning-view"));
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
export function GtmApp({ page, accountId = null }: { page: PageName; accountId?: string | null }) {
  const [entry, setEntry] = useState<SampleEntry | null>(null);
  useEffect(() => {
    setEntry(sampleEntry());
  }, []);
  return (
    <>
      {entry ? <SampleBanner entry={entry} /> : null}
      <CommandMenu
        role="owner"
        mode={entry ? "sample" : "connected"}
        buttonless
      />
      <GtmAppPage page={page} accountId={accountId} sample={entry} />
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

function GtmAppPage({ page, accountId = null, sample }: { page: PageName; accountId?: string | null; sample: SampleEntry | null }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [email, setEmail] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adminGuide, setAdminGuide] = useState(false);
  const [chip, setChip] = useState<ChipStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // BP-13b: what the app found when it opened (restore, post-restore hold, backup problem, Google paused).
  const [launchNotes, setLaunchNotes] = useState<LaunchNotesView | null>(null);
  const [versions, setVersions] = useState<{ backupId: string; createdAtMs: number }[] | null>(null);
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

  // Stage, setup, plain language, agent card and blockers (BP-04b).
  const [plain, setPlain] = useState(false);
  const [today, setToday] = useState<TodayView | null>(null);
  // BP-10: first value on Today, between setup step 2 and step 3.
  const [firstValueApi, setFirstValueApi] = useState<FirstValueApi | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [blockerFailed, setBlockerFailed] = useState<Partial<Record<BlockerId, string>>>({});
  const [blockerBusy, setBlockerBusy] = useState<BlockerId | null>(null);
  const [basics, setBasics] = useState<ActiveConfig | null>(null);
  const [settingsStatus, setSettingsStatus] = useState("");
  // BP-31: the company sign-in rule and the data-location list on Settings.
  const [signinDomain, setSigninDomain] = useState<string | null>(null);
  const [showWhere, setShowWhere] = useState(false);
  // Accounts (BP-05b): the workspace the screen reads, and the placeholder account page.
  const [accountsWs, setAccountsWs] = useState<string | null>(null);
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
    const cached = recallAccountName(new URLSearchParams(window.location.search).get("id") ?? "");
    if (cached) setAccountName(cached);
  }, [page]);
  // BP-05a: open "Same company?" / "Same person?" questions (Settings).
  const [dedupe, setDedupe] = useState<DedupeQuestion[]>([]);
  const [dedupeStatus, setDedupeStatus] = useState<string | null>(null);
  // Setup wizard (BP-04a) and Settings -> Your data reached from it.
  const [setup, setSetup] = useState<{ api: SetupApi; view: SetupView } | null>(null);
  // BP-32: this browser's role and seat in a shared workspace (the Owner when working alone).
  const [team, setTeam] = useState<{ ctx: ActionContext; membershipId: string | null; sharingReady: boolean } | null>(null);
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

  const refreshChip = useCallback(async () => {
    if (managerRef.current) setChip(await managerRef.current.chip());
  }, []);

  const connect = useCallback(
    async (token: GoogleToken, displayName: string | null) => {
      tokenRef.current = token;
      sharedRef.current?.set(token);
      setEmail(token.email || null);
      setName(displayName ?? token.email ?? null);
      setError(null);
      setAdminGuide(false);
      setPhase("connected");
      await refreshChip();
    },
    [refreshChip],
  );

  useEffect(() => {
    let cancelled = false;
    let tickTimer: ReturnType<typeof setInterval> | null = null;
    document.body.dataset.hydrated = "true";
    {
      const sec = new URLSearchParams(window.location.search).get("section");
      setTeamSection(TEAM_SECTIONS.includes(sec as TeamSection) ? (sec as TeamSection) : null);
    }
    setFromSetup(new URLSearchParams(window.location.search).get("from") === "setup");
    const cfg = readE2EConfig(APP_ENV);
    cfgRef.current = cfg;
    if (cfg?.drill) applyDrillClock();
    sharedRef.current = new SharedToken(browserTokenChannel());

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
      setEmail(token.email);
      setName(cfg.name ?? token.email);
      setPhase(sampleNow ? "sample" : "connected");
      if (!sampleNow) setAppMode("connected");
    } else {
      setPhase(sampleNow ? "sample" : "signed_out");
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
      if (page === "accounts" || page === "account") setAccountsWs(ws);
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
        const [{ initBrowserDb, restoreAndCount }, { DriveBackupStore }, { googleDriveTransport }, { BackupManager: BackupManagerCls }] =
          await Promise.all([
            import("@/lib/app/browser-db"),
            import("@/lib/backup/drive"),
            import("@/lib/backup/drive-transport"),
            import("@/lib/backup/manager"),
          ]);
        if (sampleNow) {
          await openSamplePage(cfg);
          return;
        }
        let db = await initBrowserDb({ e2e: !!cfg });
        if (cancelled) return;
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
            session: founder ? { email: tokenRef.current?.email ?? "", signedInAtMs: nowMs() } : null,
          });
          modes.enterSample();
          await clearSampleData({ modes, realDb: founder ? db : null, idempotencyId: `sample.clear:${nowMs()}`, dropSampleDb: () => deleteSampleIdb(!!cfg) });
          setAppMode(founder && tokenRef.current ? "connected" : "signed_out");
        }
        // BP-13b drills: fakes of Drive and Gmail that outlive a purged browser (test-only, never in production).
        const drillMod = cfg?.drill ? await import("@/lib/app/drill-bridge") : null;
        const fakes = drillMod ? drillMod.drillFakes(cfg?.email ?? "founder@example.com") : null;
        if (drillMod && cfg?.drillNewestBackupFromDevice) await drillMod.stageOlderBackupFrom(cfg.drillNewestBackupFromDevice);
        const transport = fakes ? fakes.drive : cfg ? fakeDriveTransport({ quota: cfg.driveQuota, down: cfg.driveDown }) : googleDriveTransport(() => tokenRef.current);
        dbRef.current = db;
        setRealProvidersDb(db);
        // BP-31 (D644): the sign-in mirror follows the database (so a restored backup keeps the rule).
        {
          const [{ buildBackupHeader }, domainMod] = await Promise.all([import("@/lib/backup/header"), import("@/lib/auth/domain")]);
          const restriction = (await buildBackupHeader(db)).domain_restriction;
          domainMod.writeMirror(restriction);
          if (!cancelled) setSigninDomain(restriction);
        }
        driveRef.current = transport;
        const store = new DriveBackupStore({
          transport,
          getToken: () => (fakes?.googleDisabled() ? null : tokenRef.current),
          nowMs,
        });
        // BP-13b launch (D482): restore from Drive when this browser is empty, the post-restore
        // hold, an interrupted backup, Google pausing our client. Runs before anything reads data.
        if (tokenRef.current) {
          const lv = await import("@/lib/app/launch-view");
          const { GmailAdapter, gmailFetchTransport } = await import("@/lib/mail/gmail");
          const gmailT = fakes ? fakes.gmail : cfg ? (await import("@/lib/app/fakes-gmail")).fakeGmailTransport({ address: cfg.email ?? "founder@example.com", nowMs }).transport : gmailFetchTransport();
          const gmail = new GmailAdapter({ transport: gmailT, getToken: () => gmailTokenRef.current ?? (fakes ? fakes.gmailToken() : null), nowMs });
          const wsL = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
          const launchDeps = {
            ws: wsL,
            e2e: !!cfg,
            store,
            gmail,
            mailboxId: "",
            deviceId: "this-device",
            nowMs,
            requestToken: async () =>
              fakes?.googleDisabled() ? { ok: false as const, error: "invalid_client" } : { ok: true as const, token: tokenRef.current },
          };
          const out = await lv.launchInBrowser({ ...launchDeps, db });
          if (cancelled) return;
          db = out.db;
          dbRef.current = db;
          setRealProvidersDb(db);
          setLaunchNotes(out.notes);
          if (out.result.recovery === "pending") {
            // Keep trying the post-restore check; the hold line goes when it finishes.
            const timer = setInterval(async () => {
              const r = await lv.resumeInBrowser({ ...launchDeps, db: dbRef.current! }).catch(() => null);
              if (!r || r.result.recovery === "pending") return;
              clearInterval(timer);
              setLaunchNotes((prev) => (prev ? { ...prev, hold: null } : prev));
            }, 3000);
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
        managerRef.current = new BackupManagerCls({ db, store, deviceId: "this-device", nowMs, restoreAndCount });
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
          const purge = await runRetentionPurge(db, { ws: wsSetup, nowMs: at, zone });
          if (purge.removed > 0) {
            const manager = managerRef.current;
            void keepAfterPurge(db, {
              ws: wsSetup,
              nowMs: at,
              keep: keepRef.current!,
              drive: transport,
              backup: manager ? verifiedBackup(db, () => manager.backupNow()) : null,
            });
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
        // BP-19: learning fixtures (e2e only); the weekly job runs once storage is ready (below).
        if (cfg?.learning) await (await import("@/lib/app/learning-e2e")).seedLearningForE2E(db, wsSetup, cfg);
        // BP-28: proposals, an applied change and variant counts (e2e only).
        if (cfg?.seedBp28) await (await import("@/lib/app/learning-extras")).seedLearningExtrasForE2E(db, wsSetup, cfg.seedBp28);
        if (cfg?.rights === "seeded") await (await import("@/lib/app/rights-e2e")).seedRightsForE2E(db, wsSetup, transport);
        // BP-06: the account page seed (e2e only; real actions for the account and its people).
        if (cfg?.account) await (await import("@/lib/app/account-e2e")).seedAccountForE2E(db, wsSetup, cfg);
        // BP-07: Acme's draft sequence (e2e only; the real store).
        if (cfg?.account && cfg.drafts) await (await import("@/lib/app/drafts-e2e")).seedDraftsForE2E(db, wsSetup, cfg);
        // BP-11: setup step, send mode, legal identity, outreach and manual-path fixtures.
        if (cfg) await (await import("@/lib/app/bp11-e2e")).seedBp11ForE2E(db, wsSetup, cfg, { page, nowMs: nowMs() });
        if (cfg?.seedDeck) await (await import("@/lib/app/deck-e2e")).seedDeckForE2E(db, wsSetup, cfg.seedDeck);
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
        if (cfg?.backupVerified) {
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
            founderEmail: () => tokenRef.current?.email ?? cfg?.email ?? null,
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
          // BP-11 step 8 sends the founder's test email through Gmail: the in-browser fake under e2e.
          let setupGmail: import("@/lib/mail/gmail").GmailAdapter | null = null;
          if (cfg?.gmailConnected) {
            const [{ GmailAdapter }, { fakeGmailTransport }, { GMAIL_SCOPES }] = await Promise.all([
              import("@/lib/mail/gmail"),
              import("@/lib/app/fakes-gmail"),
              import("@/lib/auth/scopes"),
            ]);
            const address = cfg.email ?? "founder@example.com";
            const token: GoogleToken = { accessToken: "ya29.e2e-gmail", scopes: [...GMAIL_SCOPES], email: address, expiresAtMs: nowMs() + 3_600_000 };
            setupGmail = new GmailAdapter({ transport: fakeGmailTransport({ address, nowMs }).transport, getToken: () => token, nowMs });
          }
          const api = setupMod.createSetupApi(db, wsSetup, cfg, keyStoreRef.current, {
            founderEmail: () => tokenRef.current?.email ?? cfg?.email ?? null,
            gmail: () => setupGmail,
          });
          const view = await api.load();
          if (cancelled) return;
          setSetup({ api, view });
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
          if (!cancelled) setAccountsWs(wsSetup);
        }
        // BP-23: Your data page and Settings -> Notifications.
        if (page === "data") {
          const { createRightsApi } = await import("@/lib/app/rights-view");
          const api = createRightsApi({
            db,
            ws: wsSetup,
            drive: transport,
            keep: keepRef.current!,
            signedInAtMs: () => signedInAtRef.current,
            backupNow: async () => (managerRef.current ? managerRef.current.backupNow() : { ok: false }),
            closeOtherTabs: async () => {
              const ch = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("gtm-workspace");
              ch?.postMessage({ type: "workspace_deleted" });
              ch?.close();
            },
            dropDatabase: async () => {
              const { dropIndexedDb } = await import("@/lib/rights/keep-idb");
              await (db.raw as { close?: () => Promise<void> }).close?.();
              dbRef.current = null;
              await dropIndexedDb(cfg ? "/pglite/gtm-dashboard-e2e" : "/pglite/gtm-dashboard");
            },
            signOut: async () => {
              tokenRef.current = null;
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
        if (page === "settings" || page === "home") {
          const wsRowS = await db.query<{ id: string }>("select id from workspaces limit 1");
          if (cancelled) return;
          wsIdRef.current = wsRowS.rows[0].id;
          const { SendingController: SendingControllerCls } = await import("@/lib/app/sending");
          const ctx = { role: "owner" as const, ws: wsIdRef.current, actorId: null };
          let gmailTransport;
          if (cfg) {
            const { fakeGmailTransport, seedUnknownSend } = await import("@/lib/app/fakes-gmail");
            const address = cfg.email ?? "founder@example.com";
            const fg = fakeGmailTransport({ address, nowMs, watcherHeartbeatMinutesAgo: cfg.watcherHeartbeatMinutesAgo });
            gmailTransport = fg.transport;
            // BP-16: accounts in sequence and booking emails in the fake Gmail, before the first check.
            const be = await import("@/lib/app/booking-e2e");
            const bcfg = cfg as unknown as import("@/lib/app/booking-e2e").BookingE2EConfig;
            await be.seedBookingForE2E(db, wsIdRef.current ?? "", bcfg);
            for (const item of bcfg.fakeGmailInbox ?? []) be.deliverFakeBooking(fg.fake, item, { nowMs: nowMs(), founder: address });
            (window as unknown as { __GTM_TEST_GMAIL__?: unknown }).__GTM_TEST_GMAIL__ = {
              deliverBooking: (item: import("@/lib/app/booking-e2e").FakeInboxItem) => be.deliverFakeBooking(fg.fake, item, { nowMs: nowMs(), founder: address }),
            };
            if (cfg.gmailConnected) {
              const { connectMailbox } = await import("@/lib/mail/mailbox");
              const { GMAIL_SCOPES, SIGNIN_SCOPES: base } = await import("@/lib/auth/scopes");
              const scopes = [...new Set([...base, ...GMAIL_SCOPES])];
              const c = await connectMailbox(db, ctx, { address, scopesGranted: scopes, nowMs: nowMs() });
              // gmailTokenMissing: as after a reload, this tab has no Gmail access until a click.
              if (!cfg.gmailTokenMissing) {
                gmailTokenRef.current = { accessToken: "ya29.e2e-gmail", scopes, email: address, expiresAtMs: nowMs() + 3_600_000 };
              }
              if (c.ok && c.data && cfg.gmailPaused) {
                const { pauseMailbox } = await import("@/lib/mail/mailbox");
                await pauseMailbox(db, c.data.mailboxId, cfg.gmailPaused);
              }
              if (c.ok && c.data && cfg.mailbox) {
                // BP-12a e2e: the mailbox's ramp position and limit (the ramp trigger still applies).
                const mb = cfg.mailbox;
                const mailboxId = c.data.mailboxId;
                await db.writeOnce(`e2e.seed.mailbox:${mailboxId}`, async (tx) => {
                  await tx.query("update mailboxes set clean_days = $2, daily_cap = $3 where id = $1", [mailboxId, mb.cleanDays, mb.dailyCap]);
                });
              }
              if (c.ok && cfg.seedUnknownSend && c.data) {
                await seedUnknownSend(db, { ws: wsIdRef.current, mailboxId: c.data.mailboxId, nowMs: nowMs() });
              }
            }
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
            notify: (r) => {
              if (typeof Notification !== "undefined" && Notification.permission === "granted") {
                new Notification("New reply", { body: `${r.from} replied. Their follow-ups are stopped.` });
              }
            },
          });
          sendingRef.current = controller;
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
          setRealSendGateDeps(() => controller.gateDeps());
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
        if (!cancelled) document.body.dataset.storage = "ready";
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
      delete document.body.dataset.storage;
    };
  }, [refreshChip]);

  const onGoogle = useCallback(async () => {
    setError(null);
    setAdminGuide(false);
    const cfg = cfgRef.current;
    let resp: unknown;
    let accountEmail: string | null;
    let displayName: string | null;
    let hd: string | null;
    let emailVerified: boolean;
    if (cfg) {
      resp = fakeSignInResponse(cfg.signin ?? "success");
      accountEmail = cfg.email ?? "founder@example.com";
      displayName = cfg.name ?? accountEmail;
      hd = cfg.hd ?? null;
      emailVerified = cfg.emailVerified ?? true;
    } else {
      const g = await requestGoogleToken(CLIENT_ID, SIGNIN_REQUEST_SCOPES);
      resp = g.resp;
      accountEmail = g.accountEmail;
      displayName = g.name;
      hd = g.hd ?? null;
      emailVerified = g.emailVerified ?? false;
    }
    const r = interpretTokenResponse(resp, { nowMs: nowMs(), neededScopes: SIGNIN_SCOPES, accountEmail });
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
    if (!admitted.ok) setError(admitted.message);
  }, [connect]);

  const onSample = useCallback(() => {
    setError(null);
    // BP-24 (D571): a visitor opens the sample in its own database; clearing it returns to sign-in.
    enterSampleSession("visitor");
    reloadForSample();
  }, []);

  const onBackupNow = useCallback(async () => {
    if (!managerRef.current) return;
    setNotice("Backing up…");
    let out: { ok: boolean };
    try {
      out = await managerRef.current.backupNow();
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
  }, [refreshChip]);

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
    if (!managerRef.current) return;
    const list = await managerRef.current.listVerified();
    setVersions(list.map((b) => ({ backupId: b.backupId, createdAtMs: b.createdAtMs })));
  }, []);

  const onDisconnect = useCallback(() => {
    tokenRef.current = null;
    setPhase("signed_out");
    setEmail(null);
    setName(null);
    setNotice("Google disconnected. Your local data is kept.");
  }, []);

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
    tokenRef.current = null;
    setShowActivity(false);
    setEmail(null);
    setName(null);
    setNotice(null);
    setPhase("signed_out");
  }, []);

  const onDelete = useCallback(() => {
    if (deleteText !== "DELETE") return;
    setPhase("signed_out");
    setNotice("Everything on this device was deleted. Your Drive backups are untouched.");
  }, [deleteText]);

  // BP-31 (SIGNIN.domain): turn the company sign-in rule on or off.
  const onSetDomain = useCallback(async (domain: string | null): Promise<SignInOutcome> => {
    const db = dbRef.current;
    const ws = wsIdRef.current;
    const identity = identityRef.current;
    if (!db || !ws) return { ok: false, message: "Your workspace is still opening. Try again in a moment." };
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
  }, []);

  const onSaveKey = useCallback(async () => {
    const db = dbRef.current;
    const store = keyStoreRef.current;
    const ws = wsIdRef.current;
    if (!db || !store || !ws) return;
    const { saveKey } = await import("@/lib/ai/key-actions");
    const { maskKey } = await import("@/lib/ai/keystore");
    const r = await saveKey(db, store, { role: "owner", ws, actorId: null }, keyInput);
    if (!r.ok) {
      setKeyStatus(r.message);
      return;
    }
    setKeyMasked(maskKey(keyInput));
    setKeyInput("");
    // Confirm the key with one tiny model call (the fake transport in e2e, real otherwise).
    const { callModel } = await import("@/lib/ai/client");
    const cfg = cfgRef.current;
    const transport = cfg
      ? (await import("@/lib/app/fakes-bridge")).fakeAnthropicTransport()
      : (await import("@/lib/ai/transport")).anthropicTransport(() => store.get());
    const res = await callModel(
      { tier: "small", messages: [{ role: "user", content: "ping" }], maxTokens: 16 },
      { transport, nowMs, sleep: sleepMs },
    );
    setKeyStatus(res.outcome === "ok" ? "Key works." : `That key didn't work: ${res.message ?? res.outcome}`);
  }, [keyInput]);

  const onRemoveKey = useCallback(async () => {
    const db = dbRef.current;
    const store = keyStoreRef.current;
    const ws = wsIdRef.current;
    if (!db || !store || !ws) return;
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
      const r = await controller.connect(resp, accountEmail, tokenRef.current?.email ?? null);
      if (!r.ok) {
        setConnectError(r.message);
        setConnectCode(r.code);
        return;
      }
      setConnectCode(null);
      gmailTokenRef.current = r.token;
      await refreshSending();
      await controller.tick({ opening: true });
      await refreshSending();
    } finally {
      setSendingBusy(false);
    }
  }, [askGoogleForGmail, refreshSending]);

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
        gmailTokenRef.current = renewed.token;
        await controller.tick({ opening: true });
      }
      const r = await controller.startSession();
      if (!r.ok) setSessionError(r.message);
    } finally {
      await refreshSending();
      setSendingBusy(false);
    }
  }, [askGoogleForGmail, refreshSending]);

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
        const r = await controller.connect(resp, accountEmail, tokenRef.current?.email ?? null);
        if (!r.ok) {
          setBlockerFailed((f) => ({ ...f, gmail: r.message }));
          setNotice("Gmail isn't connected.");
          return;
        }
        gmailTokenRef.current = r.token;
        setBlockerFailed((f) => ({ ...f, gmail: undefined }));
        await refreshSending();
        setNotice("Gmail connected.");
      }
      await reloadToday();
    } finally {
      setBlockerBusy(null);
    }
  };

  if (moved) {
    return <MoveScreen permanent={permanentOrigin} />;
  }

  if (page === "setup") {
    return (
      <main>
        <h1 className="sr-only">Setup</h1>
        {!ready || !setup || !team ? (
          <StatusLine message="Loading your setup…" />
        ) : !approverDone && dbRef.current ? (
          <ApproverStep db={dbRef.current} ctx={team.ctx} nowMs={nowMs} onDone={() => setApproverDone(true)} />
        ) : (
          <SetupWizard api={setup.api} initial={setup.view} />
        )}
      </main>
    );
  }

  if (page === "settings") {
    return (
    <div className="shell">
      <Rail
        role="owner"
        current="settings"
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
          </div>
        </header>
        <LaunchNotes view={launchNotes} />
      <main>
        <h1>Settings</h1>
        {teamSection ? (
          !ready || !team || !dbRef.current ? (
            <StatusLine message="Loading your settings…" />
          ) : (
            <>
              {teamSection === "signoff" ? (
                <SignoffSettings db={dbRef.current} ctx={team.ctx} env={agencyEnv} nowMs={nowMs} zone={ZONE} />
              ) : teamSection === "client-view" ? (
                <ClientViewSettings db={dbRef.current} ctx={team.ctx} />
              ) : (
                <TeamSettings db={dbRef.current} ctx={team.ctx} myMembershipId={team.membershipId} section={teamSection} nowMs={nowMs} sharingReady={team.sharingReady} />
              )}
              {teamSection === "workspace" ? <ComplianceToggle db={dbRef.current} ctx={team.ctx} /> : null}
              <p>
                <a href="/settings" data-contract="SETTINGS.team.back">
                  All settings
                </a>
              </p>
            </>
          )
        ) : !ready ? (
          <StatusLine message="Loading your settings…" />
        ) : sample ? (
          <SampleSettings db={dbRef.current} ws={wsIdRef.current} sample signedIn={phase === "connected"} />
        ) : laterSection && dbRef.current && wsIdRef.current ? (
          <>
            {laterSection === "data-sources" && enrichDeps ? (
              <DataSourcesPanel db={dbRef.current} ctx={{ role: "owner", ws: wsIdRef.current, actorId: null }} deps={enrichDeps} />
            ) : null}
            {laterSection === "meetings" ? <RecordingSettingPanel db={dbRef.current} ctx={{ role: "owner", ws: wsIdRef.current, actorId: null }} /> : null}
            <p>
              <a href="/settings">All settings</a>
            </p>
          </>
        ) : (
          <>
            <SampleSettings db={dbRef.current} ws={wsIdRef.current} sample={false} signedIn={phase === "connected"} />
            <BasicsPanel config={basics} plain={plain} handlers={basicsHandlers} />
            <SignInPanel domain={signinDomain} onSet={onSetDomain} />
            {notif ? <NotificationsPanel prefs={notif} onSave={onSaveNotif} /> : null}
            {notif && typePrefs ? <NotificationTogglesPanel prefs={typePrefs} pauseLabel={(ms) => digestLabel(ms, notif.tz)} onSave={onSaveTypes} /> : null}
            <section aria-labelledby="where-h">
              <h2 id="where-h">Your data</h2>
              <button
                type="button"
                className="btn"
                data-contract="DATA.where"
                aria-expanded={showWhere}
                onClick={() => setShowWhere((v) => !v)}
              >
                Where your data lives
              </button>
              {showWhere ? <DataLocationList /> : null}
              {purgeLine ? <p className="wrap">{purgeLine}</p> : null}
            </section>
            <section aria-labelledby="later-links-h">
              <h2 id="later-links-h">More data and meetings</h2>
              <ul className="plain-list">
                <li>
                  <a href="/settings?section=data-sources">Data sources</a>
                </li>
                <li>
                  <a href="/settings?section=meetings">Call recordings</a>
                </li>
              </ul>
            </section>
            {dbRef.current ? <KeysPanel db={dbRef.current} ctx={ownerCtx()} /> : null}
            <AiKeyPanel
              keyMasked={keyMasked}
              status={keyStatus}
              showHelp={keyHelp}
              value={keyInput}
              onChange={setKeyInput}
              onSave={onSaveKey}
              onRemove={onRemoveKey}
              onHelp={() => setKeyHelp((v) => !v)}
            />
            <VoicePanel ready={ready} getDb={() => dbRef.current} getWs={() => wsIdRef.current} getE2E={() => cfgRef.current} />
            {dbRef.current && wsIdRef.current ? <AiSortingSetting db={dbRef.current} ws={wsIdRef.current} /> : null}
            {question ? <AgentQuestion question={question} status={askStatus} onAnswer={onAnswerQuestion} /> : null}
            <DedupeQuestions questions={dedupe} status={dedupeStatus} onAnswer={onAnswerDedupe} />
            {dbRef.current && wsIdRef.current ? <NorthStarSettings db={dbRef.current} ctx={ownerCtx()} /> : null}
            <CostPanel
              view={costView}
              value={capInput}
              fieldError={capError}
              status={capStatus}
              onChange={setCapInput}
              onSave={onSaveCap}
            />
            <SendingPanel
              state={sending}
              zone={ZONE}
              connectError={connectError}
              adminBlocked={connectCode === "admin_blocked"}
              sessionError={sessionError}
              showDetails={showCapture}
              watcherResult={watcherResult}
              busy={sendingBusy}
              onConnect={onConnectGmail}
              onDetails={() => setShowCapture((v) => !v)}
              onSession={onSession}
              onDecide={onDecide}
              onCheckWatcher={onCheckWatcher}
              limitValue={limitInput}
              limitError={limitError}
              limitStatus={limitStatus}
              onLimitChange={setLimitInput}
              onLimitSave={onLimitSave}
            />
            {accountsWs && dbRef.current ? <LinkedInSettings db={dbRef.current} ws={accountsWs} /> : null}
            {bookingView && dbRef.current ? (
              <BookingPanel
                db={dbRef.current}
                ctx={{ role: "owner", ws: wsIdRef.current ?? "", actorId: null }}
                view={bookingView}
                nowMs={nowMs}
                founderZone={ZONE}
                checkNow={async () => {
                  if (gmailTokenRef.current) await sendingRef.current?.tick();
                }}
                onChanged={() => void reloadBooking()}
              />
            ) : null}
            <section aria-labelledby="team-links-h">
              <h2 id="team-links-h">Team</h2>
              <ul>
                <li>
                  <a href="/settings?section=people" data-contract="SETTINGS.team.people">People and roles</a>
                </li>
                <li>
                  <a href="/settings?section=workspace" data-contract="SETTINGS.team.viewers">What Viewers see</a>
                </li>
                <li>
                  <a href="/settings?section=away" data-contract="SETTINGS.team.away">Away dates</a>
                </li>
                <li>
                  <a href="/settings?section=sharing" data-contract="SETTINGS.team.sharing">Your email with the team</a>
                </li>
                <li>
                  <a href="/settings?section=audit" data-contract="SETTINGS.team.audit">Audit log</a>
                </li>
              </ul>
            </section>
            <StatusLine message={settingsStatus} />
          </>
        )}
        {showActivity ? <ActivityLog entries={[]} /> : null}
        <p>
          <a href="/">Back to the app</a>
        </p>
      </main>
        <TabBar role="owner" current="settings" />
      </div>
    </div>
    );
  }

  if (page === "linkedin") {
    return (
      <div className="shell">
        <Rail
          role="owner"
          current="today"
          workspace={WORKSPACE}
          roleBadge="Owner"
          workspaces={[WORKSPACE]}
          onActivity={() => setShowActivity((v) => !v)}
          onSignOut={onSignOut}
        />
        <div className="shell-body">
          <header className="appbar">
            <span className="appbar-name wrap">{name}</span>
            <StatusChip status={chip} onFix={onBackupNow} />
          </header>
          <main>
            {!ready || !accountsWs || !dbRef.current || !liBridge ? (
              <>
                <h1>LinkedIn to send</h1>
                <StatusLine message="Loading your LinkedIn list…" />
              </>
            ) : (
              <LinkedInScreen db={dbRef.current} ws={accountsWs} nowMs={nowMs} bridge={liBridge} />
            )}
            <p>
              <a href="/">Back to Today</a>
            </p>
            {showActivity ? <ActivityLog entries={[]} /> : null}
          </main>
          <TabBar role="owner" current="today" />
        </div>
      </div>
    );
  }


  if (page === "meetings") {
    return (
      <div className="shell">
        <Rail
          role="owner"
          current="meetings"
          workspace={WORKSPACE}
          roleBadge="Owner"
          workspaces={[WORKSPACE]}
          onActivity={() => setShowActivity((v) => !v)}
          onSignOut={onSignOut}
        />
        <div className="shell-body">
          <header className="appbar">
            <span className="appbar-name wrap">{name}</span>
            <StatusChip status={chip} onFix={onBackupNow} />
          </header>
          <main>
            {!ready || !meetingsWs || !dbRef.current ? (
              <>
                <h1>Meetings</h1>
                <StatusLine message="Loading your meetings…" />
              </>
            ) : (
              <MeetingsScreen
                db={dbRef.current}
                ctx={{ role: "owner", ws: meetingsWs, actorId: null }}
                zone={ZONE}
                nowMs={nowMs}
                deps={meetingsDeps}
                initialId={new URLSearchParams(window.location.search).get("id")}
                initialView={new URLSearchParams(window.location.search).get("view")}
                refreshKey={meetingsRefresh}
              />
            )}
            {showActivity ? <ActivityLog entries={[]} /> : null}
          </main>
          <TabBar role="owner" current="meetings" />
        </div>
      </div>
    );
  }

  if (page === "accounts" || page === "account") {
    return (
      <div className="shell">
        <Rail
          role="owner"
          current="accounts"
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
            </div>
          </header>
          <LaunchNotes view={launchNotes} />
          <main>
            {page === "accounts" ? (
              !ready || !accountsWs || !dbRef.current ? (
                <>
                  <h1>Accounts</h1>
                  <StatusLine message="Loading your accounts…" />
                </>
              ) : (
                <AccountsScreen
                  db={dbRef.current}
                  ws={accountsWs}
                  zone={ZONE}
                  nowMs={nowMs}
                  initial={accountsInitial}
                  enrich={enrichDeps}
                  team={team && (team.ctx.role === "owner" || team.ctx.role === "admin") ? { ctx: team.ctx, teammates } : null}
                  headExtra={(onStatus) => (
                    <BulkApprove db={dbRef.current!} ws={accountsWs} ctx={ownerCtx()} nowMs={nowMs} session={email ? { signedIn: true, email } : null} onStatus={onStatus} />
                  )}
                />
              )
            ) : (
              <>
                {/* BP-06: the account page itself; the name the list remembered shows until storage opens. */}
                {ready ? (
                  <>
                    <AccountScreen ready={ready} getDb={() => dbRef.current} getWs={() => wsIdRef.current} getE2E={() => cfgRef.current} accountId={accountId} />
                    <DraftPanel ready={ready} getDb={() => dbRef.current} getWs={() => wsIdRef.current} getE2E={() => cfgRef.current} accountId={accountId} />
                  </>
                ) : (
                  <h1 className="wrap">{accountName ? <NameText text={accountName} /> : "Account"}</h1>
                )}
                {accountMeetings && dbRef.current ? (
                  <BookedButton
                    db={dbRef.current}
                    ctx={{ role: "owner", ws: wsIdRef.current ?? "", actorId: null }}
                    accountId={accountMeetings.id}
                    founderZone={ZONE}
                    nowMs={nowMs}
                    meetings={accountMeetings.lines}
                    onChanged={() => void reloadAccountMeetings()}
                  />
                ) : null}
                <p>
                  <a href="/accounts">Back to Accounts</a>
                </p>
              </>
            )}
            {showActivity ? <ActivityLog entries={[]} /> : null}
          </main>
          <TabBar role="owner" current="accounts" />
        </div>
      </div>
    );
  }

  if (page === "signoff") {
    // The guest's page: no workspace, no navigation; Drive's sharing decides who can open it.
    return ready ? (
      <SignoffGuest env={agencyEnv} />
    ) : (
      <main>
        <h1>Sign-off</h1>
        <StatusLine message="Opening the sign-off…" />
      </main>
    );
  }

  if (page === "agency" || page === "billing") {
    return (
      <div className="shell">
        <Rail
          role="owner"
          current="settings"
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
            <StatusChip status={chip} onFix={onBackupNow} />
          </header>
          <main>
            {!ready || !team || !dbRef.current ? (
              <>
                <h1>{page === "agency" ? "Agency" : "Billing"}</h1>
                <StatusLine message="Loading…" />
              </>
            ) : page === "agency" ? (
              <AgencyHome db={dbRef.current} ctx={team.ctx} env={agencyEnv} nowMs={nowMs} onSeatChanged={onAgencySeatChanged} />
            ) : (
              <AgencyBilling db={dbRef.current} ctx={team.ctx} env={agencyEnv} nowMs={nowMs} zone={ZONE} />
            )}
            <p>
              <a href={page === "agency" ? "/agency/billing" : "/agency"}>{page === "agency" ? "Billing" : "All clients"}</a>
            </p>
            {showActivity ? <ActivityLog entries={[]} /> : null}
          </main>
          <TabBar role="owner" current="settings" />
        </div>
      </div>
    );
  }

  // BP-15: one reply's card (`/replies?id=`), e.g. from an alert; the same section as Today.
  if (page === "replies") {
    return (
      <div className="shell">
        <Rail
          role="owner"
          current="today"
          workspace={WORKSPACE}
          roleBadge="Owner"
          workspaces={[WORKSPACE]}
          onActivity={() => setShowActivity((v) => !v)}
          onSignOut={onSignOut}
        />
        <div className="shell-body">
          <header className="appbar">
            <span className="appbar-name wrap">{name}</span>
            <StatusChip status={chip} onFix={onBackupNow} />
          </header>
          <main>
            <h1>Replies</h1>
            {ready && dbRef.current && wsIdRef.current ? (
              <RepliesSection
                db={dbRef.current}
                ws={wsIdRef.current}
                zone={ZONE}
                getKey={async () => (await keyStoreRef.current?.get()) ?? null}
                e2e={cfgRef.current}
                openParam="id"
              />
            ) : (
              <StatusLine message="Loading your replies…" />
            )}
            <p>
              <a href="/">Back to Today</a>
            </p>
            {showActivity ? <ActivityLog entries={[]} /> : null}
          </main>
          <TabBar role="owner" current="today" />
        </div>
      </div>
    );
  }

  if (page === "bulk") {
    return (
      <main>
        <h1>Bulk research run</h1>
        <p className="wrap">
          This page is only for automated tests. To research more accounts, use &ldquo;Research more accounts&rdquo; on
          the Accounts screen.
        </p>
        {bulkEst ? <BulkEstimate estimate={bulkEst} onStart={onStartBulk} onCancel={onCancelBulk} /> : null}
        {bulkStatus ? (
          <p role="status" className="notice wrap">
            {bulkStatus}
          </p>
        ) : null}
        <p>
          <a href="/">Back to the app</a>
        </p>
      </main>
    );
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
    return (
      <main>
        <h1>Where your data lives</h1>
        <p>
          Your data is in this browser and your Google Drive. AI requests go to Anthropic with your key. Email goes
          through your Gmail. We never receive any of it.
        </p>
        {sample ? (
          <p className="notice wrap">
            You&rsquo;re looking at the sample company. Sample data is never backed up, exported or sent; your own data and its
            backups are not touched.
          </p>
        ) : (
          <>
        <p>
          <StatusChip status={chip} onFix={onBackupNow} />
        </p>
        <LaunchNotes view={launchNotes} />
        <dl>
          <dt>Connected Google account</dt>
          <dd className="wrap">{email ?? "Not connected"}</dd>
          <dt>Where data is</dt>
          <dd>This browser (a real database) and your Google Drive app folder.</dd>
        </dl>
        <DataLocationList />
        <div className="stack">
          <button type="button" data-contract="DATA.backup_now" onClick={onBackupNow} disabled={!ready}>
            Back up now
          </button>
          <button type="button" data-contract="DATA.download" onClick={onDownload} disabled={!ready}>
            Download a backup file
          </button>
          <button type="button" data-contract="DATA.restore" onClick={onRestoreList} disabled={!ready}>
            Restore a version
          </button>
          <button type="button" data-contract="DATA.disconnect" onClick={onDisconnect}>
            Disconnect Google
          </button>
        </div>
        {versions ? (
          <section aria-labelledby="versions-heading">
            <h2 id="versions-heading">Backup versions</h2>
            {versions.length === 0 ? <p>No verified backups yet.</p> : <ul>{versions.map((v) => <li key={v.backupId}>{v.backupId}</li>)}</ul>}
          </section>
        ) : null}
        <section>
          <h2 id="delete-heading">Delete everything on this device</h2>
          <button type="button" data-contract="DATA.delete_device" aria-expanded={deviceDeleteOpen} onClick={() => setDeviceDeleteOpen((v) => !v)}>
            Delete everything on this device
          </button>
          {deviceDeleteOpen ? (
            <>
              <label htmlFor="delete-confirm">Type DELETE to confirm</label>
              <input id="delete-confirm" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} />
              <button type="button" onClick={onDelete} disabled={deleteText !== "DELETE"}>
                Confirm: remove it from this device
              </button>
            </>
          ) : null}
        </section>
          </>
        )}
        {notice ? (
          <p role="status" className="notice">
            {notice}
          </p>
        ) : null}
        <section id="your-data" aria-labelledby="your-data-h">
          <h2 id="your-data-h">Your data</h2>
          <p className="wrap">
            Everything you add lives in this browser and in your Google Drive. Anthropic processes AI requests made with your
            own key. Google holds your Gmail and your Drive backup. We, the makers of this app, receive nothing.
          </p>
          <p className="wrap">
            Export everything as spreadsheets, delete this whole workspace, or handle one person&rsquo;s request to see or delete
            their data.
          </p>
          <RightsPanel api={rights} onStepUp={onStepUp} />
          {fromSetup ? (
            <p>
              <a href="/setup">Back to setup</a>
            </p>
          ) : null}
        </section>
        <p>
          <a href="/">Back to the app</a>
        </p>
      </main>
    );
  }

  if (phase === "loading") {
    return (
      <main>
        <h1 className="sr-only">Today</h1>
        <StatusLine message="Loading your workspace…" />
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
          {cardOpen ? <AgentCard onOk={onCardOk} /> : null}
          {today && !sample ? (
            <BlockersPanel blockers={today.blockers} failed={blockerFailed} busy={blockerBusy} onAction={onBlocker} sendItems={sendBlockerItems} />
          ) : null}
          {ready && dbRef.current && wsIdRef.current ? (
            <>
              {sample ? null : <GuidePanel db={dbRef.current} ws={wsIdRef.current} />}
              <TipCard db={dbRef.current} ws={wsIdRef.current} />
              <ReviewHelpers db={dbRef.current} ws={wsIdRef.current} />
            </>
          ) : null}
          {today && !sample ? (
            <SendControls
              getDb={() => dbRef.current}
              getWs={() => wsIdRef.current ?? ""}
              nowMs={nowMs}
              getOperator={() => sendingRef.current?.operatorCheck() ?? null}
              deviceId={DEVICE_ID}
              getDrive={() => driveRef.current}
              getSession={() => (email ? { signedIn: true, email } : null)}
            />
          ) : null}
          {sending?.unconfirmed.map((u) => (
            <UnconfirmedSendCard key={u.id} send={u} busy={sendingBusy} onDecide={onDecide} level={2} />
          ))}
          {(sending?.unconfirmed.length ?? 0) > 0 && sessionError ? (
            <p role="alert" className="wrap">
              {sessionError}
            </p>
          ) : null}
          {manual ? <ManualToday api={manual.api} initial={manual.view} /> : null}
          {meetingsToCheck && dbRef.current ? (
            <MeetingsToCheckPanel
              db={dbRef.current}
              ctx={{ role: "owner", ws: wsIdRef.current ?? "", actorId: null }}
              data={meetingsToCheck}
              onChanged={() => void reloadMeetings()}
            />
          ) : null}
          {firstValueApi ? <FirstValue api={firstValueApi} onContinue={() => window.location.assign("/setup")} /> : null}
          {dbRef.current && wsIdRef.current ? <TodayAsks db={dbRef.current} ws={wsIdRef.current} nowMs={nowMs} /> : null}
          {dbRef.current && wsIdRef.current ? (
            <ReviewDeck
              db={dbRef.current}
              ws={wsIdRef.current}
              ctx={ownerCtx()}
              nowMs={nowMs}
              session={email ? { signedIn: true, email } : null}
              approveFails={cfgRef.current?.approveFails}
            />
          ) : null}
          {dbRef.current && wsIdRef.current ? <StageQuestions db={dbRef.current} ws={wsIdRef.current} ctx={ownerCtx()} nowMs={nowMs} /> : null}
          {dbRef.current && wsIdRef.current ? <NotificationsList db={dbRef.current} ws={wsIdRef.current} ctx={ownerCtx()} /> : null}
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
          <section aria-label="Needs you">
            <h2 id="needs-you-h">Needs you</h2>
            {ready && accountsWs && dbRef.current ? <LinkedInCell db={dbRef.current} ws={accountsWs} nowMs={nowMs} onCount={setLiCount} /> : null}
            {dbRef.current && wsIdRef.current ? (
              <RepliesSection
                db={dbRef.current}
                ws={wsIdRef.current}
                zone={ZONE}
                getKey={async () => (await keyStoreRef.current?.get()) ?? null}
                e2e={cfgRef.current}
                onCount={setReplyCount}
                openParam="reply"
              />
            ) : null}
            {dbRef.current && wsIdRef.current ? <NeedsYou db={dbRef.current} ws={wsIdRef.current} nowMs={nowMs} /> : null}
            {replyCount === 0 && liCount === 0 ? (
              <>
                <p className="empty-status">All clear</p>
                <p className="wrap">New replies and approvals will appear here.</p>
              </>
            ) : null}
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
          </section>
          {ready && dbRef.current && wsIdRef.current ? (
            <LastWeekCard
              db={dbRef.current}
              ws={wsIdRef.current}
              role="owner"
              nowMs={nowMs}
              zone={ZONE}
              force={cfgRef.current?.learning === "last_week"}
            />
          ) : null}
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
