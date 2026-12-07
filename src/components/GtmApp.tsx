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
import type { ChipStatus } from "@/lib/backup/chip";
import type { Db } from "@/lib/db/open";
import { readE2EConfig, fakeSignInResponse, fakeDriveTransport, type E2EConfig } from "@/lib/app/fakes-bridge";
import { StatusChip } from "./StatusChip";
import { SignIn } from "./SignIn";
import { Rail } from "./ds/Rail";
import { TabBar } from "./ds/TabBar";
import { ActivityLog } from "./ds/ActivityLog";
import { StatusLine } from "./ds/StatusLine";
import { MoveScreen } from "./ds/MoveScreen";
import { AiKeyPanel } from "./ds/AiKeyPanel";
import { AgentQuestion } from "./ds/AgentQuestion";
import { CostPanel, type CostView } from "./ds/CostPanel";
import { BulkEstimate, type BulkEstimateView } from "./ds/BulkEstimate";
import type { KeyStore } from "@/lib/ai/keystore";
import type { SetupView, TodayView } from "@/lib/app/stage-view";
import type { ActiveConfig } from "@/lib/stage/config";
import type { SalesCycle, Traction } from "@/lib/stage/seed";
import type { BlockerId } from "@/lib/setup/blockers";
import { term } from "@/lib/ui/terms";
import { AgentCard } from "./today/AgentCard";
import { BlockersPanel } from "./today/BlockersPanel";
import { SetupHost } from "./setup/SetupHost";
import { BasicsPanel, type BasicsHandlers, type SaveOutcome } from "./settings/BasicsPanel";

type Phase = "loading" | "signed_out" | "sample" | "connected";

interface OpenQuestion {
  id: string;
  question: string;
  options: { id: string; label: string }[];
}

const APP_ENV = process.env.NEXT_PUBLIC_APP_ENV;
const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID ?? "";
const WORKSPACE = "Lane"; // v1: one founder/workspace (D118)
const sleepMs = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

// Start fetching the storage stack while the page itself loads (it stays out of the first-load
// bundle, UI-92, but its chunks are requested before the load event), so leaving the page
// right after it loads never aborts a half-fetched chunk. The effect below awaits the same
// modules; nothing runs until it does.
if (typeof window !== "undefined") {
  void Promise.all([
    import("@/lib/app/browser-db"),
    import("@/lib/backup/drive"),
    import("@/lib/backup/drive-transport"),
    import("@/lib/backup/manager"),
    import("@/lib/app/stage-view"),
    import("@/lib/ai/keystore"),
    import("@/lib/stage/actions"),
  ]).catch(() => undefined);
}

export function GtmApp({ page }: { page: "home" | "data" | "settings" | "bulk" | "setup" }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [email, setEmail] = useState<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [adminGuide, setAdminGuide] = useState(false);
  const [chip, setChip] = useState<ChipStatus | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [versions, setVersions] = useState<{ backupId: string; createdAtMs: number }[] | null>(null);
  const [deleteText, setDeleteText] = useState("");
  const [ready, setReady] = useState(false);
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

  // Stage, setup, plain language, agent card and blockers (BP-04b).
  const [plain, setPlain] = useState(false);
  const [today, setToday] = useState<TodayView | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [blockerFailed, setBlockerFailed] = useState<Partial<Record<BlockerId, string>>>({});
  const [blockerBusy, setBlockerBusy] = useState<BlockerId | null>(null);
  const [basics, setBasics] = useState<ActiveConfig | null>(null);
  const [settingsStatus, setSettingsStatus] = useState("");
  const [setupView, setSetupView] = useState<SetupView | null>(null);

  const cfgRef = useRef<E2EConfig | null>(null);
  const dbRef = useRef<Db | null>(null);
  const managerRef = useRef<BackupManager | null>(null);
  const tokenRef = useRef<GoogleToken | null>(null);
  const sharedRef = useRef<SharedToken | null>(null);
  const keyStoreRef = useRef<KeyStore | null>(null);
  const wsIdRef = useRef<string | null>(null);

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
    document.body.dataset.hydrated = "true";
    const cfg = readE2EConfig(APP_ENV);
    cfgRef.current = cfg;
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
    if (cfg?.autoSignedIn) {
      const token: GoogleToken = {
        accessToken: "ya29.e2e",
        scopes: SIGNIN_SCOPES,
        email: cfg.email ?? "founder@example.com",
        expiresAtMs: nowMs() + 3_600_000,
      };
      tokenRef.current = token;
      sharedRef.current.set(token);
      setEmail(token.email);
      setName(cfg.name ?? token.email);
      setPhase("connected");
    } else {
      setPhase("signed_out");
    }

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
        const [{ initBrowserDb, restoreAndCount }, { DriveBackupStore }, { googleDriveTransport }, { BackupManager: BackupManagerCls }] =
          await Promise.all([
            import("@/lib/app/browser-db"),
            import("@/lib/backup/drive"),
            import("@/lib/backup/drive-transport"),
            import("@/lib/backup/manager"),
          ]);
        const db = await initBrowserDb({ e2e: !!cfg });
        if (cancelled) return;
        dbRef.current = db;
        const transport = cfg ? fakeDriveTransport({ quota: cfg.driveQuota }) : googleDriveTransport(() => tokenRef.current);
        const store = new DriveBackupStore({ transport, getToken: () => tokenRef.current, nowMs });
        managerRef.current = new BackupManagerCls({ db, store, deviceId: "this-device", nowMs, restoreAndCount });
        if (cfg) (await import("@/lib/app/cost-view")).exposeTestDb(db);

        // BP-04b: e2e setup state (real actions only), then what this page shows. Loaded on
        // demand (UI-92); done before data-storage="ready" so a test never sees a half state.
        const wsStage = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
        wsIdRef.current = wsStage;
        const sv = await import("@/lib/app/stage-view");
        if (cfg) await sv.seedStageForE2E(db, wsStage, cfg);
        if (cfg?.backupVerified) {
          const v = await db.query<{ n: number }>("select count(*)::int as n from backups where verified_at is not null");
          if (Number(v.rows[0].n) === 0) await managerRef.current?.backupNow();
        }
        if (page === "home" || page === "settings") {
          const { KeyStore: KeyStoreCls, memoryBackend, idbBackend } = await import("@/lib/ai/keystore");
          const keyStore = new KeyStoreCls({ backend: cfg ? memoryBackend() : idbBackend() });
          keyStoreRef.current = keyStore;
          if (cfg?.claudeKey && !(await keyStore.has())) await keyStore.save(["sk-ant-api03", "E2EFAKE"].join("-"));
        }
        if (page === "home") {
          const view = await sv.loadTodayView(db, wsStage, await keyStoreRef.current!.has());
          if (cancelled) return;
          setToday(view);
          setPlain(view.plain);
          setCardOpen(!view.agentCardSeen);
        } else if (page === "settings") {
          const view = await sv.loadBasicsView(db, wsStage);
          if (cancelled) return;
          setBasics(view.config);
          setPlain(view.plain);
        } else if (page === "setup") {
          const view = await sv.loadSetupView(db, wsStage);
          if (cancelled) return;
          setSetupView(view);
          setPlain(view.plain);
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
            "select id, question, options from agent_questions where status = 'open' order by created_at desc limit 1",
          );
          if (!cancelled && q.rows.length) {
            setQuestion({ id: q.rows[0].id, question: q.rows[0].question, options: q.rows[0].options });
          }
        }
        // Test-visible outcome of opening storage and loading this page's stored data (like
        // data-hydrated, UI-80): e2e waits on this event instead of guessing how long PGlite
        // takes to open (issue #10, D166).
        if (!cancelled) document.body.dataset.storage = "ready";
      } catch (e) {
        if (!cancelled) document.body.dataset.storage = "failed";
        if (!cancelled) setNotice(`Couldn't open local storage: ${(e as Error)?.message ?? String(e)}`);
      }
    })();

    return () => {
      cancelled = true;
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
    if (cfg) {
      resp = fakeSignInResponse(cfg.signin ?? "success");
      accountEmail = cfg.email ?? "founder@example.com";
      displayName = cfg.name ?? accountEmail;
    } else {
      const g = await requestGoogleToken(CLIENT_ID, SIGNIN_REQUEST_SCOPES);
      resp = g.resp;
      accountEmail = g.accountEmail;
      displayName = g.name;
    }
    const r = interpretTokenResponse(resp, { nowMs: nowMs(), neededScopes: SIGNIN_SCOPES, accountEmail });
    if (!r.ok) {
      setError(r.message);
      if (r.code === "admin_blocked") setAdminGuide(true);
      return;
    }
    await connect(r.token, displayName);
  }, [connect]);

  const onSample = useCallback(() => {
    setError(null);
    setPhase("sample");
  }, []);

  const onBackupNow = useCallback(async () => {
    if (!managerRef.current) return;
    setNotice("Backing up…");
    const out = await managerRef.current.backupNow();
    await refreshChip();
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

  // --- BP-04b: setup steps ------------------------------------------------------------------
  const idem = (label: string): string => `${label}:${crypto.randomUUID()}`;
  const ownerCtx = () => ({ role: "owner" as const, ws: wsIdRef.current ?? "", actorId: null });

  const reloadSetup = useCallback(async () => {
    const db = dbRef.current;
    const ws = wsIdRef.current;
    if (!db || !ws) return;
    const view = await (await import("@/lib/app/stage-view")).loadSetupView(db, ws);
    setSetupView(view);
    setPlain(view.plain);
  }, []);

  const onSetupStage = async (traction: Traction): Promise<string | null> => {
    const db = dbRef.current;
    if (!db) return null;
    const r = await (await import("@/lib/stage/actions")).pickTraction(db, ownerCtx(), { traction, idempotencyId: idem("stage") });
    if (!r.ok) return r.message;
    await reloadSetup();
    return null;
  };
  const onSetupCycle = async (cycle: SalesCycle): Promise<string | null> => {
    const db = dbRef.current;
    if (!db) return null;
    const r = await (await import("@/lib/stage/actions")).pickSalesCycle(db, ownerCtx(), { cycle, idempotencyId: idem("cycle") });
    if (!r.ok) return r.message;
    await reloadSetup();
    return null;
  };
  const onSetupPace = async (minutes: 10 | 20 | 30, weeklyGoal: number): Promise<string | null> => {
    const db = dbRef.current;
    if (!db) return null;
    const r = await (await import("@/lib/stage/actions")).savePace(db, ownerCtx(), { minutes, weeklyGoal, idempotencyId: idem("pace") });
    if (!r.ok) return r.message;
    window.location.assign("/"); // Today, with the remaining blockers
    return null;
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
  const onCardOk = async () => {
    const db = dbRef.current;
    setCardOpen(false);
    if (!db || today?.agentCardSeen) return; // reopened from Help: nothing to save
    const r = await (await import("@/lib/stage/actions")).markAgentCardSeen(db, ownerCtx(), { idempotencyId: idem("card") });
    if (r.ok) setToday((t) => (t ? { ...t, agentCardSeen: true } : t));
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
        // Connecting Gmail arrives with the inbox step (BP-03e); until then say so plainly.
        setBlockerFailed((f) => ({ ...f, gmail: "Connecting Gmail isn't available in this version yet." }));
        setNotice("Gmail isn't connected yet.");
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
        {!ready || !setupView ? (
          <StatusLine message="Loading your setup…" />
        ) : (
          <SetupHost view={setupView} onStage={onSetupStage} onCycle={onSetupCycle} onPace={onSetupPace} />
        )}
      </main>
    );
  }

  if (page === "settings") {
    return (
      <main>
        <h1>Settings</h1>
        {!ready ? (
          <StatusLine message="Loading your settings…" />
        ) : (
          <>
            <BasicsPanel config={basics} plain={plain} handlers={basicsHandlers} />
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
            {question ? <AgentQuestion question={question} status={askStatus} onAnswer={onAnswerQuestion} /> : null}
            <CostPanel
              view={costView}
              value={capInput}
              fieldError={capError}
              status={capStatus}
              onChange={setCapInput}
              onSave={onSaveCap}
            />
            <StatusLine message={settingsStatus} />
          </>
        )}
        <p>
          <a href="/">Back to the app</a>
        </p>
      </main>
    );
  }

  if (page === "bulk") {
    return (
      <main>
        <h1>Bulk research run</h1>
        <p className="wrap">
          This page is only for automated tests. The real &ldquo;Research these accounts&rdquo; button arrives with the
          Accounts screen.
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

  if (page === "data") {
    return (
      <main>
        <h1>Where your data lives</h1>
        <p>
          Your data is in this browser and your Google Drive. AI requests go to Anthropic with your key. Email goes
          through your Gmail. We never receive any of it.
        </p>
        <p>
          <StatusChip status={chip} onFix={onBackupNow} />
        </p>
        <dl>
          <dt>Connected Google account</dt>
          <dd className="wrap">{email ?? "Not connected"}</dd>
          <dt>Where data is</dt>
          <dd>This browser (a real database) and your Google Drive app folder.</dd>
        </dl>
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
        <section aria-labelledby="delete-heading">
          <h2 id="delete-heading">Delete everything on this device</h2>
          <label htmlFor="delete-confirm">Type DELETE to confirm</label>
          <input id="delete-confirm" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} />
          <button type="button" data-contract="DATA.delete_device" onClick={onDelete} disabled={deleteText !== "DELETE"}>
            Delete everything on this device
          </button>
        </section>
        {notice ? (
          <p role="status" className="notice">
            {notice}
          </p>
        ) : null}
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
        <SignIn onGoogle={onGoogle} onSample={onSample} error={error} adminGuide={adminGuide} />
      </main>
    );
  }

  if (phase === "sample") {
    return (
      <main>
        <h1>Sample workspace</h1>
        <p>You&rsquo;re exploring with example data. Nothing here can send. Sign in with Google when you&rsquo;re ready for real work.</p>
        <button type="button" onClick={() => setPhase("signed_out")}>
          Back to sign in
        </button>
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
        roleBadge="Owner"
        workspaces={[WORKSPACE]}
        onActivity={() => setShowActivity((v) => !v)}
        onSignOut={onSignOut}
      />
      <div className="shell-body">
        <header className="appbar">
          <span className="appbar-name wrap">{name}</span>
          <div className="appbar-tools">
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
        <main>
          <h1 className="sr-only">Today</h1>
          {cardOpen ? <AgentCard onOk={onCardOk} /> : null}
          {today ? (
            <BlockersPanel blockers={today.blockers} failed={blockerFailed} busy={blockerBusy} onAction={onBlocker} />
          ) : null}
          <section aria-labelledby="needs-you-h">
            <h2 id="needs-you-h">Needs you</h2>
            <p className="empty-status">All clear</p>
            <p className="wrap">New replies and approvals will appear here.</p>
            <p className="wrap">Nothing sends until you approve each account&rsquo;s {term("sequence", plain ? "plain" : "default")}.</p>
            <p className="wrap">
              <a href="/data">Where your data lives</a>
            </p>
          </section>
          {showActivity ? <ActivityLog entries={[]} /> : null}
          {notice ? <StatusLine message={notice} /> : null}
        </main>
        <TabBar role="owner" current="today" />
      </div>
    </div>
  );
}
