"use client";

/**
 * Pages other than Today, split out of GtmApp so they load only when opened (UI-92: Today's
 * first load stays within 200 KB gzip). GtmApp keeps all state; each page gets what it shows.
 */
import { useState } from "react";
import { Brand } from "./ds/Brand";
import { SectionIndex } from "./ds/SectionIndex";
import type React from "react";
import dynamic from "next/dynamic";
import { Rail } from "./ds/Rail";
import { StatusChip } from "./StatusChip";
import { StatusLine } from "./ds/StatusLine";
import { nowMs } from "@/lib/clock";
import { ActivityLog } from "./ds/ActivityLog";
import { TabBar } from "./ds/TabBar";
import { NameText } from "./ds/NameText";
import type { OpenQuestion } from "./GtmApp";
import { CMDK_EVENT } from "@/lib/cmdk/event";

// BP-26 part 2: follow-up panels on Accounts, Replies and Meetings.
const FollowUps = dynamic(() => import("./followups/FollowUps").then((m) => m.FollowUps), { ssr: false });
// BP-24: Settings in the sample, and the app-bar Search button that opens the one ⌘K menu (D572).
const SampleSettings = dynamic(() => import("./extras/SampleSettings").then((m) => m.SampleSettings), { ssr: false });

function SearchButton() {
  return (
    <button type="button" className="btn" data-contract="CMDK.open" onClick={() => window.dispatchEvent(new Event(CMDK_EVENT))}>
      Search
    </button>
  );
}

const WORKSPACE = "Lane";
const ROLE_WORD = {
  owner: "Owner",
  admin: "Admin",
  member: "Member",
  viewer: "Viewer",
} as const;
const LaunchNotes = dynamic(
  () => import("./LaunchNotes").then((m) => m.LaunchNotes),
  { ssr: false },
);
const SignoffSettings = dynamic(
  () => import("./agency/AgencyScreens").then((m) => m.SignoffSettings),
  { ssr: false },
);
const ZONE =
  typeof Intl !== "undefined"
    ? Intl.DateTimeFormat().resolvedOptions().timeZone
    : "UTC";
const ClientViewSettings = dynamic(
  () => import("./agency/AgencyScreens").then((m) => m.ClientViewSettings),
  { ssr: false },
);
const TeamSettings = dynamic(
  () => import("./team/TeamSettings").then((m) => m.TeamSettings),
  { ssr: false },
);
const ComplianceToggle = dynamic(
  () => import("./agency/AgencyScreens").then((m) => m.ComplianceToggle),
  { ssr: false },
);
const DataSourcesPanel = dynamic(
  () => import("./later/LaterPanels").then((m) => m.DataSourcesPanel),
  { ssr: false },
);
const RecordingSettingPanel = dynamic(
  () => import("./later/LaterPanels").then((m) => m.RecordingSettingPanel),
  { ssr: false },
);
// BP-27 Settings → Pipeline and the win/loss ICP suggestion load on demand (UI-92).
const PipelinePanel = dynamic(() => import("./settings/PipelinePanel").then((m) => m.PipelinePanel), { ssr: false });
const IcpSuggestion = dynamic(() => import("./settings/PipelinePanel").then((m) => m.IcpSuggestion), { ssr: false });
const BasicsPanel = dynamic(
  () => import("./settings/BasicsPanel").then((m) => m.BasicsPanel),
  { ssr: false },
);
const SignInPanel = dynamic(
  () => import("./settings/SignInPanel").then((m) => m.SignInPanel),
  { ssr: false },
);
const NotificationsPanel = dynamic(
  () =>
    import("./settings/NotificationsPanel").then((m) => m.NotificationsPanel),
  { ssr: false },
);
const NotificationTogglesPanel = dynamic(
  () =>
    import("./settings/NotificationTogglesPanel").then(
      (m) => m.NotificationTogglesPanel,
    ),
  { ssr: false },
);
function digestLabel(ms: number, tz: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
    .format(ms)
    .replace(/, (\d{1,2}:\d{2})/, " at $1");
}
const DataLocationList = dynamic(
  () => import("./DataLocationList").then((m) => m.DataLocationList),
  { ssr: false },
);
const KeysPanel = dynamic(
  () => import("./settings/KeysPanel").then((m) => m.KeysPanel),
  { ssr: false },
);
const AiKeyPanel = dynamic(
  () => import("./ds/AiKeyPanel").then((m) => m.AiKeyPanel),
  { ssr: false },
);
const VoicePanel = dynamic(
  () => import("./voice/VoicePanel").then((m) => m.VoicePanel),
  { ssr: false },
);
const AiSortingSetting = dynamic(
  () => import("./replies/AiSortingSetting").then((m) => m.AiSortingSetting),
  { ssr: false },
);
const AgentQuestion = dynamic(
  () => import("./ds/AgentQuestion").then((m) => m.AgentQuestion),
  { ssr: false },
);
const DedupeQuestions = dynamic(
  () => import("./ds/DedupeQuestions").then((m) => m.DedupeQuestions),
  { ssr: false },
);
// BP-25: snooze/follow (account page) and research extras (Settings) load on their own (UI-92).
const SnoozeFollow = dynamic(() => import("./research/SnoozeFollow").then((m) => m.SnoozeFollow), { ssr: false });
const WhatArguesAgainst = dynamic(() => import("./research/AgainstAndGroup").then((m) => m.WhatArguesAgainst), { ssr: false });
const BuyingGroupSection = dynamic(() => import("./research/AgainstAndGroup").then((m) => m.BuyingGroupSection), { ssr: false });
const ResearchExtras = dynamic(() => import("./research/ResearchExtras").then((m) => m.ResearchExtras), { ssr: false });
const NorthStarSettings = dynamic(
  () => import("./learning/NorthStarSettings").then((m) => m.NorthStarSettings),
  { ssr: false },
);
const CostPanel = dynamic(
  () => import("./ds/CostPanel").then((m) => m.CostPanel),
  { ssr: false },
);
const SendingPanel = dynamic(
  () => import("./ds/SendingPanel").then((m) => m.SendingPanel),
  { ssr: false },
);
const SuppressionPanel = dynamic(
  () => import("./settings/SuppressionPanel").then((m) => m.SuppressionPanel),
  { ssr: false },
);
const HealthResumePanel = dynamic(
  () => import("./settings/HealthResumePanel").then((m) => m.HealthResumePanel),
  { ssr: false },
);
const BouncePanel = dynamic(
  () => import("./accounts/BouncePanel").then((m) => m.BouncePanel),
  { ssr: false },
);
const LinkedInSettings = dynamic(
  () => import("./linkedin/LinkedInSettings").then((m) => m.LinkedInSettings),
  { ssr: false },
);
const BookingPanel = dynamic(
  () => import("./booking/BookingPanels").then((m) => m.BookingPanel),
  { ssr: false },
);
const RightsPanel = dynamic(
  () => import("./data/RightsPanel").then((m) => m.RightsPanel),
  { ssr: false },
);
const LinkedInScreen = dynamic(
  () => import("./linkedin/LinkedInScreen").then((m) => m.LinkedInScreen),
  { ssr: false },
);
const MeetingsScreen = dynamic(
  () => import("./meetings/MeetingsScreen").then((m) => m.MeetingsScreen),
  { ssr: false },
);
const AccountsScreen = dynamic(
  () => import("./accounts/AccountsScreen").then((m) => m.AccountsScreen),
  { ssr: false },
);
const BulkApprove = dynamic(
  () => import("./approval/BulkApprove").then((m) => m.BulkApprove),
  { ssr: false },
);
const AccountScreen = dynamic(
  () => import("./accounts/AccountScreen").then((m) => m.AccountScreen),
  { ssr: false },
);
const DraftPanel = dynamic(
  () => import("./drafts/DraftPanel").then((m) => m.DraftPanel),
  { ssr: false },
);
const BookedButton = dynamic(
  () => import("./booking/BookingPanels").then((m) => m.BookedButton),
  { ssr: false },
);
const SignoffGuest = dynamic(
  () => import("./agency/AgencyScreens").then((m) => m.SignoffGuest),
  { ssr: false },
);
const AgencyHome = dynamic(
  () => import("./agency/AgencyScreens").then((m) => m.AgencyHome),
  { ssr: false },
);
const AgencyBilling = dynamic(
  () => import("./agency/AgencyScreens").then((m) => m.AgencyBilling),
  { ssr: false },
);
const RepliesSection = dynamic(
  () => import("./replies/RepliesSection").then((m) => m.RepliesSection),
  { ssr: false },
);
const BulkEstimate = dynamic(
  () => import("./ds/BulkEstimate").then((m) => m.BulkEstimate),
  { ssr: false },
);
const ApproverStep = dynamic(
  () => import("./team/ApproverStep").then((m) => m.ApproverStep),
  { ssr: false },
);
// BP-26: Outlook connect and the setup's track step load on demand (UI-92).
const SetupExtras = dynamic(() => import("./setup/OutlookAndTracks").then((m) => m.SetupExtras), { ssr: false });
const OutlookSettings = dynamic(() => import("./setup/OutlookAndTracks").then((m) => m.OutlookSettings), { ssr: false });
const SetupWizard = dynamic(
  () => import("./setup/SetupWizard").then((m) => m.SetupWizard),
  { ssr: false },
);

export interface SettingsPageProps {
  /** BP-13: the Drive transport the Do-not-contact list appends to (the add-only suppression file). */
  driveRef?: { current: import("@/lib/backup/drive").DriveTransport | null };
  /** BP-24: the sample company is open (D571). */
  sample: boolean;
  signedIn: boolean;
  icpEdit: import("@/lib/stage/validate").DefaultsEdit | null;
  setSettingsStatus: (message: string) => void;
  outlookApi: import("@/lib/app/outlook-view").OutlookApi | null;
  team: {
    ctx: import("@/lib/db/action").ActionContext;
    membershipId: string | null;
    sharingReady: boolean;
  } | null;
  teamWs: import("@/components/team/TeamSwitcher").TeamWorkspace[] | undefined;
  setShowActivity: (value: React.SetStateAction<boolean>) => void;
  onSignOut: () => void;
  name: string | null;
  chip: import("@/lib/backup/chip").ChipStatus | null;
  onBackupNow: () => Promise<void>;
  launchNotes: import("@/components/LaunchNotes").LaunchNotesView | null;
  teamSection: import("@/components/team/sections").TeamSection | null;
  ready: boolean;
  dbRef: React.RefObject<import("@/lib/db/open").Db | null>;
  agencyEnv: import("@/lib/app/agency-e2e").AgencyEnv | null;
  laterSection: "data-sources" | "meetings" | null;
  wsIdRef: React.RefObject<string | null>;
  enrichDeps: import("@/lib/enrich/actions").EnrichDeps | null;
  basics: import("@/lib/stage/config").ActiveConfig | null;
  plain: boolean;
  basicsHandlers: import("@/components/settings/BasicsPanel").BasicsHandlers;
  signinDomain: string | null;
  onSetDomain: (
    domain: string | null,
  ) => Promise<import("@/components/settings/SignInPanel").SignInOutcome>;
  notif:
    import("@/components/settings/NotificationsPanel").NotifPrefsView | null;
  onSaveNotif: (p: {
    digestTime: string;
    alsoEmailMe: boolean;
  }) => Promise<
    | { ok: boolean; message: string; nextLabel?: undefined }
    | { ok: boolean; message: string; nextLabel: string }
  >;
  typePrefs: import("@/lib/notify/prefs").TypePrefs | null;
  onSaveTypes: (input: {
    types?:
      | Partial<
          Record<
            | "positive_reply"
            | "meeting_booked"
            | "meeting_changed"
            | "meeting_soon"
            | "opt_out"
            | "send_failure"
            | "bounce_spike"
            | "safety_pause"
            | "research_finished"
            | "approval_done"
            | "weekly_lessons"
            | "followed_signal",
            boolean
          >
        >
      | undefined;
    pauseRealtime?: boolean | undefined;
  }) => Promise<
    | { ok: false; message: string; prefs?: undefined }
    | {
        ok: true;
        prefs: import("@/lib/notify/prefs").TypePrefs;
        message?: undefined;
      }
  >;
  showWhere: boolean;
  setShowWhere: (value: React.SetStateAction<boolean>) => void;
  purgeLine: string | null;
  ownerCtx: () => { role: "owner"; ws: string; actorId: null };
  keyMasked: string | null;
  keyStatus: string | null;
  keyHelp: boolean;
  keyInput: string;
  setKeyInput: (value: React.SetStateAction<string>) => void;
  onSaveKey: () => Promise<void>;
  onRemoveKey: () => Promise<void>;
  setKeyHelp: (value: React.SetStateAction<boolean>) => void;
  cfgRef: React.RefObject<import("@/lib/app/fakes-bridge").E2EConfig | null>;
  question: import("@/components/GtmApp").OpenQuestion | null;
  askStatus: string | null;
  onAnswerQuestion: (choice: string) => Promise<void>;
  dedupe: import("@/components/ds/DedupeQuestions").DedupeQuestion[];
  dedupeStatus: string | null;
  onAnswerDedupe: (questionId: string, same: boolean) => Promise<void>;
  costView: import("@/components/ds/CostPanel").CostView | null;
  capInput: string;
  capError: string | null;
  capStatus: string | null;
  setCapInput: (value: React.SetStateAction<string>) => void;
  onSaveCap: () => Promise<void>;
  sending: import("@/lib/app/sending").SendingState | null;
  connectError: string | null;
  connectCode: string | null;
  sessionError: string | null;
  showCapture: boolean;
  watcherResult: string | null;
  sendingBusy: boolean;
  onConnectGmail: () => Promise<void>;
  setShowCapture: (value: React.SetStateAction<boolean>) => void;
  onSession: () => Promise<void>;
  onDecide: (sendId: string, choice: "sent" | "send_again") => Promise<void>;
  onCheckWatcher: () => Promise<void>;
  limitInput: string;
  limitError: string | null;
  limitStatus: string | null;
  setLimitInput: (value: React.SetStateAction<string>) => void;
  onLimitSave: () => Promise<void>;
  onPauseMailbox: () => Promise<void>;
  accountsWs: string | null;
  bookingView: import("@/lib/app/booking-view").BookingSettingsView | null;
  gmailTokenRef: React.RefObject<import("@/lib/auth/token").GoogleToken | null>;
  sendingRef: React.RefObject<
    import("@/lib/app/sending").SendingController | null
  >;
  reloadBooking: () => Promise<void>;
  settingsStatus: string;
  showActivity: boolean;
}

export function SettingsPage(p: SettingsPageProps) {
  const {
    team,
    teamWs,
    setShowActivity,
    onSignOut,
    name,
    chip,
    onBackupNow,
    launchNotes,
    teamSection,
    ready,
    dbRef,
    agencyEnv,
    laterSection,
    wsIdRef,
    enrichDeps,
    basics,
    plain,
    basicsHandlers,
    signinDomain,
    onSetDomain,
    notif,
    onSaveNotif,
    typePrefs,
    onSaveTypes,
    showWhere,
    setShowWhere,
    purgeLine,
    ownerCtx,
    keyMasked,
    keyStatus,
    keyHelp,
    keyInput,
    setKeyInput,
    onSaveKey,
    onRemoveKey,
    setKeyHelp,
    cfgRef,
    question,
    askStatus,
    onAnswerQuestion,
    dedupe,
    dedupeStatus,
    onAnswerDedupe,
    costView,
    capInput,
    capError,
    capStatus,
    setCapInput,
    onSaveCap,
    sending,
    connectError,
    connectCode,
    sessionError,
    showCapture,
    watcherResult,
    sendingBusy,
    onConnectGmail,
    setShowCapture,
    onSession,
    onDecide,
    onCheckWatcher,
    limitInput,
    limitError,
    limitStatus,
    setLimitInput,
    onLimitSave,
    onPauseMailbox,
    accountsWs,
    bookingView,
    gmailTokenRef,
    sendingRef,
    reloadBooking,
    settingsStatus,
    showActivity,
  } = p;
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
        <main className="settings-page">
          <h1>Settings</h1>
          <SectionIndex />
          {teamSection ? (
            !ready || !team || !dbRef.current ? (
              <StatusLine message="Loading your settings…" />
            ) : (
              <>
                {teamSection === "signoff" ? (
                  <SignoffSettings
                    db={dbRef.current}
                    ctx={team.ctx}
                    env={agencyEnv}
                    nowMs={nowMs}
                    zone={ZONE}
                  />
                ) : teamSection === "client-view" ? (
                  <ClientViewSettings db={dbRef.current} ctx={team.ctx} />
                ) : (
                  <TeamSettings
                    db={dbRef.current}
                    ctx={team.ctx}
                    myMembershipId={team.membershipId}
                    section={teamSection}
                    nowMs={nowMs}
                    sharingReady={team.sharingReady}
                  />
                )}
                {teamSection === "workspace" ? (
                  <ComplianceToggle db={dbRef.current} ctx={team.ctx} />
                ) : null}
                <p>
                  <a href="/settings" data-contract="SETTINGS.team.back">
                    All settings
                  </a>
                </p>
              </>
            )
          ) : !ready ? (
            <StatusLine message="Loading your settings…" />
          ) : p.sample ? (
            <SampleSettings db={dbRef.current} ws={wsIdRef.current} sample signedIn={p.signedIn} />
          ) : laterSection && dbRef.current && wsIdRef.current ? (
            <>
              {laterSection === "data-sources" && enrichDeps ? (
                <DataSourcesPanel
                  db={dbRef.current}
                  ctx={{ role: "owner", ws: wsIdRef.current, actorId: null }}
                  deps={enrichDeps}
                />
              ) : null}
              {laterSection === "meetings" ? (
                <RecordingSettingPanel
                  db={dbRef.current}
                  ctx={{ role: "owner", ws: wsIdRef.current, actorId: null }}
                />
              ) : null}
              <p>
                <a href="/settings">All settings</a>
              </p>
            </>
          ) : (
            <>
              <SampleSettings db={dbRef.current} ws={wsIdRef.current} sample={false} signedIn={p.signedIn} />
              {p.icpEdit ? (
                <IcpSuggestion
                  edit={p.icpEdit}
                  onSave={async (edit) => {
                    const r = await basicsHandlers.save(edit);
                    p.setSettingsStatus(r.message);
                    return r;
                  }}
                />
              ) : null}
              <BasicsPanel
                config={basics}
                plain={plain}
                handlers={basicsHandlers}
              />
              {dbRef.current && wsIdRef.current ? (
                <PipelinePanel db={dbRef.current} ctx={{ role: "owner", ws: wsIdRef.current, actorId: null }} nowMs={nowMs} announce={p.setSettingsStatus} />
              ) : null}
              <SignInPanel domain={signinDomain} onSet={onSetDomain} />
              {notif ? (
                <NotificationsPanel prefs={notif} onSave={onSaveNotif} />
              ) : null}
              {notif && typePrefs ? (
                <NotificationTogglesPanel
                  prefs={typePrefs}
                  pauseLabel={(ms) => digestLabel(ms, notif.tz)}
                  onSave={onSaveTypes}
                />
              ) : null}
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
              {dbRef.current ? (
                <KeysPanel db={dbRef.current} ctx={ownerCtx()} />
              ) : null}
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
              <VoicePanel
                ready={ready}
                getDb={() => dbRef.current}
                getWs={() => wsIdRef.current}
                getE2E={() => cfgRef.current}
              />
              {dbRef.current && wsIdRef.current ? (
                <AiSortingSetting db={dbRef.current} ws={wsIdRef.current} />
              ) : null}
              {question ? (
                <AgentQuestion
                  question={question}
                  status={askStatus}
                  onAnswer={onAnswerQuestion}
                />
              ) : null}
              <DedupeQuestions
                questions={dedupe}
                status={dedupeStatus}
                onAnswer={onAnswerDedupe}
              />
              {wsIdRef.current && dbRef.current ? <ResearchExtras db={dbRef.current} ws={wsIdRef.current} nowMs={nowMs} /> : null}
              {dbRef.current && wsIdRef.current ? (
                <NorthStarSettings db={dbRef.current} ctx={ownerCtx()} />
              ) : null}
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
                onPauseMailbox={onPauseMailbox}
              />
              {p.outlookApi ? <OutlookSettings api={p.outlookApi} /> : null}
              {accountsWs && dbRef.current ? (
                <>
                  <LinkedInSettings db={dbRef.current} ws={accountsWs} />
                  {/* BP-13: Sending health (a paused mailbox's resume checklist) and Do-not-contact. */}
                  <HealthResumePanel
                    db={dbRef.current}
                    ctx={{ role: "owner", ws: accountsWs, actorId: null }}
                    nowMs={nowMs}
                  />
                  <SuppressionPanel
                    db={dbRef.current}
                    ctx={{ role: "owner", ws: accountsWs, actorId: null }}
                    getDrive={() => p.driveRef?.current ?? null}
                  />
                </>
              ) : null}
              {bookingView && dbRef.current ? (
                <BookingPanel
                  db={dbRef.current}
                  ctx={{
                    role: "owner",
                    ws: wsIdRef.current ?? "",
                    actorId: null,
                  }}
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
                    <a
                      href="/settings?section=people"
                      data-contract="SETTINGS.team.people"
                    >
                      People and roles
                    </a>
                  </li>
                  <li>
                    <a
                      href="/settings?section=workspace"
                      data-contract="SETTINGS.team.viewers"
                    >
                      What Viewers see
                    </a>
                  </li>
                  <li>
                    <a
                      href="/settings?section=away"
                      data-contract="SETTINGS.team.away"
                    >
                      Away dates
                    </a>
                  </li>
                  <li>
                    <a
                      href="/settings?section=sharing"
                      data-contract="SETTINGS.team.sharing"
                    >
                      Your email with the team
                    </a>
                  </li>
                  <li>
                    <a
                      href="/settings?section=audit"
                      data-contract="SETTINGS.team.audit"
                    >
                      Audit log
                    </a>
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

export interface DataPageProps {
  /** BP-24: the sample company is open; backup, export and delete stay hidden (D576). */
  sample: boolean;
  chip: import("@/lib/backup/chip").ChipStatus | null;
  onBackupNow: () => Promise<void>;
  launchNotes: import("@/components/LaunchNotes").LaunchNotesView | null;
  email: string | null;
  ready: boolean;
  onDownload: () => Promise<void>;
  onRestoreList: () => Promise<void>;
  onDisconnect: () => void;
  onRestoreVersion: (v: import("@/lib/app/versions-view").BackupVersion) => Promise<void>;
  versions: import("@/lib/app/versions-view").BackupVersion[] | null;
  deviceDeleteOpen: boolean;
  setDeviceDeleteOpen: (value: React.SetStateAction<boolean>) => void;
  deleteText: string;
  setDeleteText: (value: React.SetStateAction<string>) => void;
  onDelete: () => Promise<void>;
  notice: string | null;
  rights: {
    workspaceName(): Promise<string>;
    exportAll(): Promise<import("@/lib/app/rights-view").RightsOutcome>;
    deleteAll(
      typedName: string,
    ): Promise<import("@/lib/app/rights-view").RightsOutcome>;
    finishDeletion(): Promise<boolean>;
    list(): Promise<import("@/lib/rights/dsr").DsrRow[]>;
    log(
      email: string,
      type: import("@/lib/rights/dsr").DsrType,
    ): Promise<import("@/lib/app/rights-view").RightsOutcome>;
    complete(
      requestId: string,
    ): Promise<import("@/lib/app/rights-view").RightsOutcome>;
  } | null;
  onStepUp: () => Promise<boolean>;
  fromSetup: boolean;
}

/** "Restore a version" (D273): the versions, newest first, each with a second press to confirm. */
/** The button that opened the confirmation is gone, so focus moves to its replacement (WCAG 2.4.3). */
const focusOnce = (el: HTMLButtonElement | null) => el?.focus();

function VersionList({ versions, onRestore }: { versions: NonNullable<DataPageProps["versions"]>; onRestore: DataPageProps["onRestoreVersion"] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
  return (
    <section aria-labelledby="versions-heading">
      <h2 id="versions-heading">Backup versions</h2>
      {versions.length === 0 ? (
        <p>No verified backups yet.</p>
      ) : (
        <ul className="stack">
          {versions.map((v) => {
            const label = when.format(v.createdAtMs);
            return (
              <li key={v.id}>
                {label} · {v.where === "drive" ? "Google Drive" : "Copy on this device"}{" "}
                {picked === v.id ? (
                  <>
                    <span className="wrap">This replaces what is here now. A copy of it is kept on this device. </span>
                    <button type="button" className="btn" data-contract="DATA.restore_version" ref={focusOnce} onClick={() => onRestore(v)}>
                      Restore this version
                    </button>{" "}
                    <button type="button" className="btn" onClick={() => setPicked(null)}>
                      Cancel
                    </button>
                  </>
                ) : (
                  <button type="button" className="btn" aria-label={`Restore the version from ${label}`} onClick={() => setPicked(v.id)}>
                    Restore
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function DataPage(p: DataPageProps) {
  const {
    chip,
    onBackupNow,
    launchNotes,
    email,
    ready,
    onDownload,
    onRestoreList,
    onRestoreVersion,
    onDisconnect,
    versions,
    deviceDeleteOpen,
    setDeviceDeleteOpen,
    deleteText,
    setDeleteText,
    onDelete,
    notice,
    rights,
    onStepUp,
    fromSetup,
  } = p;
  return (
    <main className="data-page">
      <h1>Where your data lives</h1>
      <p>
        Your data is in this browser and your Google Drive. AI requests go to
        Anthropic with your key. Email goes through your Gmail. We never receive
        any of it.
      </p>
      {p.sample ? (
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
        <dd>
          This browser (a real database) and your Google Drive app folder.
        </dd>
      </dl>
      <DataLocationList />
      <div className="stack">
        <button
          type="button"
          data-contract="DATA.backup_now"
          onClick={onBackupNow}
          disabled={!ready}
        >
          Back up now
        </button>
        <button
          type="button"
          data-contract="DATA.download"
          onClick={onDownload}
          disabled={!ready}
        >
          Download a backup file
        </button>
        <button
          type="button"
          data-contract="DATA.restore"
          onClick={onRestoreList}
          disabled={!ready}
        >
          Restore a version
        </button>
        <button
          type="button"
          data-contract="DATA.disconnect"
          onClick={onDisconnect}
        >
          Disconnect Google
        </button>
      </div>
      {versions ? (
        <VersionList versions={versions} onRestore={onRestoreVersion} />
      ) : null}
      <section>
        <h2 id="delete-heading">Delete everything on this device</h2>
        <button
          type="button"
          data-contract="DATA.delete_device"
          aria-expanded={deviceDeleteOpen}
          onClick={() => setDeviceDeleteOpen((v) => !v)}
        >
          Delete everything on this device
        </button>
        {deviceDeleteOpen ? (
          <>
            <p className="wrap">
              This removes your workspace, recordings and Claude key from this browser. Your Google Drive backups stay, so
              signing in again brings your work back.
            </p>
            {chip?.needsFix ? (
              <p className="notice wrap">
                Your latest changes aren&rsquo;t in your Google Drive yet. Press Back up now first, or you will lose them.
              </p>
            ) : null}
            <label htmlFor="delete-confirm">Type DELETE to confirm</label>
            <input
              id="delete-confirm"
              value={deleteText}
              onChange={(e) => setDeleteText(e.target.value)}
            />
            <button
              type="button"
              onClick={onDelete}
              disabled={deleteText !== "DELETE"}
            >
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
      {/* BP-24 (D576): no export or delete in the sample. */}
      {p.sample ? null : (
      <section id="your-data" aria-labelledby="your-data-h">
        <h2 id="your-data-h">Your data</h2>
        <p className="wrap">
          Everything you add lives in this browser and in your Google Drive.
          Anthropic processes AI requests made with your own key. Google holds
          your Gmail and your Drive backup. We, the makers of this app, receive
          nothing.
        </p>
        <p className="wrap">
          Export everything as spreadsheets, delete this whole workspace, or
          handle one person&rsquo;s request to see or delete their data.
        </p>
        <RightsPanel api={rights} onStepUp={onStepUp} />
        {fromSetup ? (
          <p>
            <a href="/setup">Back to setup</a>
          </p>
        ) : null}
      </section>
      )}
      <p>
        <a href="/">Back to the app</a>
      </p>
    </main>
  );
}

export interface LinkedInPageProps {
  setShowActivity: (value: React.SetStateAction<boolean>) => void;
  onSignOut: () => void;
  name: string | null;
  chip: import("@/lib/backup/chip").ChipStatus | null;
  onBackupNow: () => Promise<void>;
  ready: boolean;
  accountsWs: string | null;
  dbRef: React.RefObject<import("@/lib/db/open").Db | null>;
  liBridge: import("@/lib/linkedin/extension-bridge").ExtensionBridge | null;
  showActivity: boolean;
}

export function LinkedInPage(p: LinkedInPageProps) {
  const {
    setShowActivity,
    onSignOut,
    name,
    chip,
    onBackupNow,
    ready,
    accountsWs,
    dbRef,
    liBridge,
    showActivity,
  } = p;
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
            <LinkedInScreen
              db={dbRef.current}
              ws={accountsWs}
              nowMs={nowMs}
              bridge={liBridge}
            />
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

export interface MeetingsPageProps {
  setShowActivity: (value: React.SetStateAction<boolean>) => void;
  onSignOut: () => void;
  name: string | null;
  chip: import("@/lib/backup/chip").ChipStatus | null;
  onBackupNow: () => Promise<void>;
  ready: boolean;
  meetingsWs: string | null;
  dbRef: React.RefObject<import("@/lib/db/open").Db | null>;
  meetingsDeps: import("@/lib/app/meetings-view").MeetingsDeps | null;
  meetingsRefresh: number;
  showActivity: boolean;
}

export function MeetingsPage(p: MeetingsPageProps) {
  const {
    setShowActivity,
    onSignOut,
    name,
    chip,
    onBackupNow,
    ready,
    meetingsWs,
    dbRef,
    meetingsDeps,
    meetingsRefresh,
    showActivity,
  } = p;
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
              initialView={new URLSearchParams(window.location.search).get(
                "view",
              )}
              refreshKey={meetingsRefresh}
            />
          )}
          {ready && meetingsWs && dbRef.current ? <FollowUps db={dbRef.current} ws={meetingsWs} page="meetings" zone={ZONE} nowMs={nowMs} /> : null}
          {showActivity ? <ActivityLog entries={[]} /> : null}
        </main>
        <TabBar role="owner" current="meetings" />
      </div>
    </div>
  );
}

export interface AccountsPageProps {
  /** D277: asks for Google again after a page load. */
  confirmBar: React.ReactNode;
  /** BP-25: accounts back from snooze this open. */
  woken: string[];
  team: {
    ctx: import("@/lib/db/action").ActionContext;
    membershipId: string | null;
    sharingReady: boolean;
  } | null;
  teamWs: import("@/components/team/TeamSwitcher").TeamWorkspace[] | undefined;
  setShowActivity: (value: React.SetStateAction<boolean>) => void;
  onSignOut: () => void;
  name: string | null;
  chip: import("@/lib/backup/chip").ChipStatus | null;
  onBackupNow: () => Promise<void>;
  launchNotes: import("@/components/LaunchNotes").LaunchNotesView | null;
  page:
    | "signoff"
    | "meetings"
    | "home"
    | "data"
    | "settings"
    | "bulk"
    | "setup"
    | "accounts"
    | "account"
    | "agency"
    | "billing"
    | "linkedin"
    | "replies";
  ready: boolean;
  accountsWs: string | null;
  dbRef: React.RefObject<import("@/lib/db/open").Db | null>;
  accountsInitial: import("@/lib/app/accounts-initial").AccountsInitial | null;
  enrichDeps: import("@/lib/enrich/actions").EnrichDeps | null;
  teammates: import("@/components/team/OwnerPicker").Teammate[];
  ownerCtx: () => { role: "owner"; ws: string; actorId: null };
  email: string | null;
  wsIdRef: React.RefObject<string | null>;
  cfgRef: React.RefObject<import("@/lib/app/fakes-bridge").E2EConfig | null>;
  accountId: string | null;
  accountName: string | null;
  accountMeetings: {
    id: string;
    lines: import("@/lib/app/booking-view").AccountMeetingLine[];
  } | null;
  reloadAccountMeetings: () => Promise<void>;
  showActivity: boolean;
}

export function AccountsPage(p: AccountsPageProps) {
  const {
    team,
    teamWs,
    setShowActivity,
    onSignOut,
    name,
    chip,
    onBackupNow,
    launchNotes,
    page,
    ready,
    accountsWs,
    dbRef,
    accountsInitial,
    enrichDeps,
    teammates,
    ownerCtx,
    email,
    confirmBar,
    wsIdRef,
    cfgRef,
    accountId,
    accountName,
    accountMeetings,
    reloadAccountMeetings,
    showActivity,
  } = p;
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
              <>
              {p.woken.length ? (
                <ul role="status" className="notice wrap" aria-label="Back from snooze">
                  {p.woken.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              ) : null}
              {confirmBar}
              <AccountsScreen
                db={dbRef.current}
                ws={accountsWs}
                zone={ZONE}
                nowMs={nowMs}
                initial={accountsInitial}
                enrich={enrichDeps}
                team={
                  team &&
                  (team.ctx.role === "owner" || team.ctx.role === "admin")
                    ? { ctx: team.ctx, teammates }
                    : null
                }
                headExtra={(onStatus) => (
                  <BulkApprove
                    db={dbRef.current!}
                    ws={accountsWs}
                    ctx={ownerCtx()}
                    nowMs={nowMs}
                    session={email ? { signedIn: true, email } : null}
                    onStatus={onStatus}
                  />
                )}
              />
              </>
            )
          ) : (
            <>
              {/* BP-06: the account page itself; the name the list remembered shows until storage opens. */}
              {ready ? (
                <>
                  <AccountScreen
                    ready={ready}
                    getDb={() => dbRef.current}
                    getWs={() => wsIdRef.current}
                    getE2E={() => cfgRef.current}
                    accountId={accountId}
                  />
                  <DraftPanel
                    ready={ready}
                    getDb={() => dbRef.current}
                    getWs={() => wsIdRef.current}
                    getE2E={() => cfgRef.current}
                    accountId={accountId}
                  />
                </>
              ) : (
                <h1 className="wrap">
                  {accountName ? <NameText text={accountName} /> : "Account"}
                </h1>
              )}
              {accountMeetings && dbRef.current ? (
                <BookedButton
                  db={dbRef.current}
                  ctx={{
                    role: "owner",
                    ws: wsIdRef.current ?? "",
                    actorId: null,
                  }}
                  accountId={accountMeetings.id}
                  founderZone={ZONE}
                  nowMs={nowMs}
                  meetings={accountMeetings.lines}
                  onChanged={() => void reloadAccountMeetings()}
                />
              ) : null}
              {ready && accountName && accountsWs && dbRef.current ? (
                <SnoozeFollow db={dbRef.current} ws={accountsWs} accountId={new URLSearchParams(window.location.search).get("id") ?? ""} nowMs={nowMs} />
              ) : null}
              {/* BP-25 part 2: What argues against (DISCONF.*) and the Series A+ buying group (GROUP.view). */}
              {ready && accountName && accountsWs && dbRef.current ? (
                <>
                  <WhatArguesAgainst db={dbRef.current} ws={accountsWs} accountId={new URLSearchParams(window.location.search).get("id") ?? ""} nowMs={nowMs} />
                  <BuyingGroupSection db={dbRef.current} ws={accountsWs} accountId={new URLSearchParams(window.location.search).get("id") ?? ""} />
                </>
              ) : null}
              <p>
                <a href="/accounts">Back to Accounts</a>
              </p>
            </>
          )}
          {showActivity ? <ActivityLog entries={[]} /> : null}
          {/* BP-13: hard bounces and "Use {name} instead" (BOUNCE.suggest). */}
          {page === "accounts" && ready && accountsWs && dbRef.current ? <FollowUps db={dbRef.current} ws={accountsWs} page="accounts" zone={ZONE} nowMs={nowMs} /> : null}
          {page === "accounts" && ready && accountsWs && dbRef.current ? (
            <BouncePanel
              db={dbRef.current}
              ctx={{ role: "owner", ws: accountsWs, actorId: null }}
            />
          ) : null}
        </main>
        <TabBar role="owner" current="accounts" />
      </div>
    </div>
  );
}

export interface SignoffPageProps {
  ready: boolean;
  agencyEnv: import("@/lib/app/agency-e2e").AgencyEnv | null;
}

export function SignoffPage(p: SignoffPageProps) {
  const { ready, agencyEnv } = p;
  return ready ? (
    <SignoffGuest env={agencyEnv} />
  ) : (
    <main>
      <h1>Sign-off</h1>
      <StatusLine message="Opening the sign-off…" />
    </main>
  );
}

export interface AgencyPageProps {
  team: {
    ctx: import("@/lib/db/action").ActionContext;
    membershipId: string | null;
    sharingReady: boolean;
  } | null;
  teamWs: import("@/components/team/TeamSwitcher").TeamWorkspace[] | undefined;
  setShowActivity: (value: React.SetStateAction<boolean>) => void;
  onSignOut: () => void;
  name: string | null;
  chip: import("@/lib/backup/chip").ChipStatus | null;
  onBackupNow: () => Promise<void>;
  ready: boolean;
  dbRef: React.RefObject<import("@/lib/db/open").Db | null>;
  page:
    | "signoff"
    | "meetings"
    | "home"
    | "data"
    | "settings"
    | "bulk"
    | "setup"
    | "accounts"
    | "account"
    | "agency"
    | "billing"
    | "linkedin"
    | "replies";
  agencyEnv: import("@/lib/app/agency-e2e").AgencyEnv | null;
  onAgencySeatChanged: () => Promise<void>;
  showActivity: boolean;
}

export function AgencyPage(p: AgencyPageProps) {
  const {
    team,
    teamWs,
    setShowActivity,
    onSignOut,
    name,
    chip,
    onBackupNow,
    ready,
    dbRef,
    page,
    agencyEnv,
    onAgencySeatChanged,
    showActivity,
  } = p;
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
            <AgencyHome
              db={dbRef.current}
              ctx={team.ctx}
              env={agencyEnv}
              nowMs={nowMs}
              onSeatChanged={onAgencySeatChanged}
            />
          ) : (
            <AgencyBilling
              db={dbRef.current}
              ctx={team.ctx}
              env={agencyEnv}
              nowMs={nowMs}
              zone={ZONE}
            />
          )}
          <p>
            <a href={page === "agency" ? "/agency/billing" : "/agency"}>
              {page === "agency" ? "Billing" : "All clients"}
            </a>
          </p>
          {showActivity ? <ActivityLog entries={[]} /> : null}
        </main>
        <TabBar role="owner" current="settings" />
      </div>
    </div>
  );
}

export interface RepliesPageProps {
  /** D277: asks for Google again after a page load. */
  confirmBar: React.ReactNode;
  googleLive: boolean;
  setShowActivity: (value: React.SetStateAction<boolean>) => void;
  onSignOut: () => void;
  name: string | null;
  chip: import("@/lib/backup/chip").ChipStatus | null;
  onBackupNow: () => Promise<void>;
  ready: boolean;
  dbRef: React.RefObject<import("@/lib/db/open").Db | null>;
  wsIdRef: React.RefObject<string | null>;
  keyStoreRef: React.RefObject<import("@/lib/ai/keystore").KeyStore | null>;
  cfgRef: React.RefObject<import("@/lib/app/fakes-bridge").E2EConfig | null>;
  showActivity: boolean;
  /** The signed-in role (D255): reply actions run as it; a Viewer sees no reply text. */
  role?: import("@/lib/db/action").ActionContext["role"];
}

export function RepliesPage(p: RepliesPageProps) {
  const {
    setShowActivity,
    onSignOut,
    name,
    chip,
    onBackupNow,
    ready,
    dbRef,
    wsIdRef,
    keyStoreRef,
    cfgRef,
    showActivity,
    role = "owner",
    googleLive,
    confirmBar,
  } = p;
  return (
    <div className="shell">
      <Rail
        role="owner"
        current="today"
        workspace={WORKSPACE}
        roleBadge={ROLE_WORD[role]}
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
          {confirmBar}
          {ready && dbRef.current && wsIdRef.current ? <FollowUps db={dbRef.current} ws={wsIdRef.current} page="replies" zone={ZONE} nowMs={nowMs} /> : null}
          {ready && dbRef.current && wsIdRef.current ? (
            <RepliesSection
              signedIn={googleLive}
              db={dbRef.current}
              ws={wsIdRef.current}
              zone={ZONE}
              getKey={async () => (await keyStoreRef.current?.get()) ?? null}
              e2e={cfgRef.current}
              openParam="id"
              emptyState
              role={role}
              readOnly={role === "viewer"}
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

export interface BulkPageProps {
  bulkEst: import("@/components/ds/BulkEstimate").BulkEstimateView | null;
  onStartBulk: () => Promise<void>;
  onCancelBulk: () => Promise<void>;
  bulkStatus: string | null;
}

export function BulkPage(p: BulkPageProps) {
  const { bulkEst, onStartBulk, onCancelBulk, bulkStatus } = p;
  return (
    <main>
      <h1>Bulk research run</h1>
      <p className="wrap">
        This page is only for automated tests. To research more accounts, use
        &ldquo;Research more accounts&rdquo; on the Accounts screen.
      </p>
      {bulkEst ? (
        <BulkEstimate
          estimate={bulkEst}
          onStart={onStartBulk}
          onCancel={onCancelBulk}
        />
      ) : null}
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

export interface SetupPageProps {
  ready: boolean;
  setup: {
    api: import("@/lib/app/setup-types").SetupApi;
    view: import("@/lib/app/setup-types").SetupView;
  } | null;
  team: {
    ctx: import("@/lib/db/action").ActionContext;
    membershipId: string | null;
    sharingReady: boolean;
  } | null;
  approverDone: boolean;
  dbRef: React.RefObject<import("@/lib/db/open").Db | null>;
  setApproverDone: (value: React.SetStateAction<boolean>) => void;
  outlookApi: import("@/lib/app/outlook-view").OutlookApi | null;
}

export function SetupPage(p: SetupPageProps) {
  const { ready, setup, team, approverDone, dbRef, setApproverDone, outlookApi } = p;
  return (
    <main className="setup-page">
      <h1 className="sr-only">Setup</h1>
      <Brand />
      {!ready || !setup || !team ? (
        <StatusLine message="Loading your setup…" />
      ) : !approverDone && dbRef.current ? (
        <ApproverStep
          db={dbRef.current}
          ctx={team.ctx}
          nowMs={nowMs}
          onDone={() => setApproverDone(true)}
        />
      ) : (
        <SetupWizard
          api={setup.api}
          initial={setup.view}
          extras={
            outlookApi
              ? (outlook: boolean) => (
                  <div className="setup-more">
                    <p className="eyebrow">Also available</p>
                    <SetupExtras api={outlookApi} outlook={outlook} />
                  </div>
                )
              : undefined
          }
        />
      )}
    </main>
  );
}
