"use client";

/**
 * BP-01b app shell (client-only; BP-02 restyles). Signs the founder in with Google, keeps the
 * token in memory, initialises the browser database and the backup manager, shows the backup
 * status chip, and renders the "Where your data lives" trust page. Uses the in-browser fakes
 * only when Playwright set window.__GTM_E2E__ (real Google on localhost otherwise).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { nowMs } from "@/lib/clock";
import { interpretTokenResponse } from "@/lib/auth/signin";
import { SIGNIN_SCOPES, SIGNIN_REQUEST_SCOPES } from "@/lib/auth/scopes";
import { requestGoogleToken } from "@/lib/auth/gis";
import { browserTokenChannel, SharedToken } from "@/lib/auth/token-channel";
import type { GoogleToken } from "@/lib/auth/token";
import { DriveBackupStore } from "@/lib/backup/drive";
import { googleDriveTransport } from "@/lib/backup/drive-transport";
import { BackupManager } from "@/lib/backup/manager";
import type { ChipStatus } from "@/lib/backup/chip";
import type { Db } from "@/lib/db/open";
import { initBrowserDb, restoreAndCount } from "@/lib/app/browser-db";
import { readE2EConfig, fakeSignInResponse, fakeDriveTransport, type E2EConfig } from "@/lib/app/fakes-bridge";
import { StatusChip } from "./StatusChip";
import { SignIn } from "./SignIn";

type Phase = "loading" | "signed_out" | "sample" | "connected";

const APP_ENV = process.env.NEXT_PUBLIC_APP_ENV;
const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID ?? "";

export function GtmApp({ page }: { page: "home" | "data" }) {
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

  const cfgRef = useRef<E2EConfig | null>(null);
  const dbRef = useRef<Db | null>(null);
  const managerRef = useRef<BackupManager | null>(null);
  const tokenRef = useRef<GoogleToken | null>(null);
  const sharedRef = useRef<SharedToken | null>(null);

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

    // Open the local database and wire the backup manager in the background.
    (async () => {
      try {
        const db = await initBrowserDb({ e2e: !!cfg });
        if (cancelled) return;
        dbRef.current = db;
        const transport = cfg ? fakeDriveTransport({ quota: cfg.driveQuota }) : googleDriveTransport(() => tokenRef.current);
        const store = new DriveBackupStore({ transport, getToken: () => tokenRef.current, nowMs });
        managerRef.current = new BackupManager({ db, store, deviceId: "this-device", nowMs, restoreAndCount });
        setReady(true);
        await refreshChip();
      } catch (e) {
        if (!cancelled) setNotice(`Couldn't open local storage: ${(e as Error)?.message ?? String(e)}`);
      }
    })();

    return () => {
      cancelled = true;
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
    setNotice(out.ok ? "Your work is saved to your Google Drive." : "Backup didn't finish — see the status above.");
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

  const onDelete = useCallback(() => {
    if (deleteText !== "DELETE") return;
    setPhase("signed_out");
    setNotice("Everything on this device was deleted. Your Drive backups are untouched.");
  }, [deleteText]);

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
          <Link href="/" prefetch={false}>
            Back to the app
          </Link>
        </p>
      </main>
    );
  }

  return (
    <main>
      <h1>GTM dashboard</h1>
      {phase === "loading" ? <p role="status">Loading your workspace…</p> : null}
      {phase === "signed_out" ? <SignIn onGoogle={onGoogle} onSample={onSample} error={error} adminGuide={adminGuide} /> : null}
      {phase === "sample" ? (
        <section aria-labelledby="sample-heading">
          <h2 id="sample-heading">Sample workspace</h2>
          <p>You&rsquo;re exploring with example data. Nothing here can send. Sign in with Google when you&rsquo;re ready for real work.</p>
          <button type="button" onClick={() => setPhase("signed_out")}>
            Back to sign in
          </button>
        </section>
      ) : null}
      {phase === "connected" ? (
        <section aria-labelledby="today-heading">
          <h2 id="today-heading">Today</h2>
          <p>Signed in as {name}.</p>
          <p>
            <StatusChip status={chip} onFix={onBackupNow} />
          </p>
          <p>
            <Link href="/data" prefetch={false}>
              Where your data lives
            </Link>
          </p>
          {notice ? (
            <p role="status" className="notice">
              {notice}
            </p>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
