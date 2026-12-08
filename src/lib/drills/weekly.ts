/**
 * The weekly data-safety drill (BP-13b, D480, D482): backup → wipe → restore → compare, then the
 * one reply-capture test email to the founder's own test address through the GC-J1 path. It is
 * the only live email the drill may send: never to a person in `people`, and it makes no AI call,
 * so it spends nothing.
 *
 * mode "dry_run" (the default, and what the build runs) uses an in-memory database, an in-memory
 * Drive and the fake Gmail: no network call at all. mode "live" needs the founder's own Google
 * sign-in (a Drive store and a Gmail adapter handed in by the drill page), so only Alicia can run
 * it (`scripts/drills/weekly.mjs --live` prints how).
 */
import { SCOPE } from "../auth/scopes";
import { PGlite } from "@electric-sql/pglite";
import { PgliteClient } from "../db/client";
import { openDatabase, type Db } from "../db/open";
import { DriveBackupStore, type DriveTransport } from "../backup/drive";
import { BackupManager } from "../backup/manager";
import { sha256Hex } from "../backup/crypto";
import { GmailAdapter } from "../mail/gmail";
import { buildRawMessage, newMessageId } from "../mail/mime";
import { FakeGmail } from "../../fakes/gmail";
import testRecipients from "../../../tooling/test-recipients.json";

export interface WeeklyDrillStep {
  name: "backup" | "wipe" | "restore" | "compare" | "reply_capture_test_email";
  ok: boolean;
  detail?: string;
}

export interface WeeklyDrillReport {
  mode: "dry_run" | "live";
  ok: boolean;
  steps: WeeklyDrillStep[];
  liveCalls: number;
  aiCalls: number;
  emails: Array<{ to: string; path: "GC-J1" }>;
}

export interface LiveDeps {
  db: Db;
  store: DriveBackupStore;
  gmail: GmailAdapter;
  founderAddress: string;
  deviceId: string;
  nowMs: () => number;
  /** Counts the calls that left the browser (for the report). */
  liveCalls: () => number;
}

export interface WeeklyDrillOptions {
  mode?: "dry_run" | "live";
  /** Must be one of the founder's own test addresses (tooling/test-recipients.json). */
  testAddress?: string;
  live?: LiveDeps;
}

const OWN_TEST_ADDRESSES: readonly string[] = (testRecipients as { recipients: string[] }).recipients.map((a) => a.toLowerCase());
const DRY_FOUNDER = "founder@example.com";

async function countAll(db: { query: Db["query"] }): Promise<Record<string, number>> {
  const t = await db.query<{ t: string }>(
    "select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1",
  );
  const out: Record<string, number> = {};
  for (const { t: name } of t.rows) {
    // The backup's own bookkeeping row and write-once key are written after the dump was taken.
    if (name === "backups" || name === "idempotency_keys") continue;
    const r = await db.query<{ n: number }>(`select count(*)::int as n from "${name}"`);
    out[name] = Number(r.rows[0].n);
  }
  return out;
}

async function restoreAndCount(bytes: Uint8Array): Promise<Record<string, number>> {
  const client = await PgliteClient.loadFromDump(new Blob([bytes as unknown as BlobPart]));
  try {
    const counts: Record<string, number> = {};
    for (const t of ["workspaces", "memberships", "settings_local", "audit_log", "diagnostics", "backups", "devices"]) {
      const r = await client.query<{ n: number }>(`select count(*)::int as n from ${t}`);
      counts[t] = Number(r.rows[0].n);
    }
    return counts;
  } finally {
    await client.close();
  }
}

/** An in-memory Drive appDataFolder for the dry run. */
function memoryDrive(): DriveTransport {
  const files = new Map<string, { name: string; bytes: Uint8Array; appProperties?: Record<string, string> }>();
  let seq = 0;
  return (req: Record<string, unknown>) => {
    if (req.op === "files.create") {
      const id = `dry_${++seq}`;
      files.set(id, { name: String(req.name), bytes: req.bytes as Uint8Array, appProperties: req.appProperties as Record<string, string> | undefined });
      return { id, name: req.name };
    }
    if (req.op === "files.get") {
      const f = files.get(String(req.fileId));
      return f ? { data: f.bytes.slice() } : { error: { code: 404, message: "not found" } };
    }
    if (req.op === "files.list") return { files: [...files].map(([id, f]) => ({ id, name: f.name, appProperties: f.appProperties })) };
    if (req.op === "files.delete") {
      files.delete(String(req.fileId));
      return {};
    }
    return { error: { code: 400, message: "unknown op" } };
  };
}

async function dryDeps(): Promise<LiveDeps> {
  const clock = { now: Date.UTC(2026, 11, 7, 17) };
  const token = { accessToken: "dry-run", expiresAtMs: clock.now + 3_600_000, scopes: [SCOPE.driveAppData] };
  const db = await openDatabase(new PgliteClient(await PGlite.create()));
  const store = new DriveBackupStore({ transport: memoryDrive(), getToken: () => ({ ...token, expiresAtMs: clock.now + 3_600_000 }) as never, nowMs: () => clock.now });
  const fake = new FakeGmail({ address: DRY_FOUNDER, nowMs: () => clock.now });
  const gmail = new GmailAdapter({ transport: fake.transport(), getToken: () => ({ ...token, expiresAtMs: clock.now + 3_600_000 }) as never, nowMs: () => clock.now });
  return { db, store, gmail, founderAddress: DRY_FOUNDER, deviceId: "weekly-drill", nowMs: () => clock.now, liveCalls: () => 0 };
}

export async function runWeeklyDrill(opts: WeeklyDrillOptions = {}): Promise<WeeklyDrillReport> {
  const mode = opts.mode ?? "dry_run";
  const to = (opts.testAddress ?? OWN_TEST_ADDRESSES[OWN_TEST_ADDRESSES.length - 1] ?? "").toLowerCase();
  // GC-J1 / D116: the drill's one email goes only to the founder's own test address.
  if (!OWN_TEST_ADDRESSES.includes(to)) throw new Error("The weekly drill only emails the founder's own test address.");
  if (mode === "live" && !opts.live) throw new Error("A live drill needs the founder's own Google sign-in: run it from the drill page.");

  const deps = mode === "live" ? opts.live! : await dryDeps();
  const steps: WeeklyDrillStep[] = [];
  const emails: WeeklyDrillReport["emails"] = [];
  const step = (name: WeeklyDrillStep["name"], ok: boolean, detail?: string) => {
    steps.push(detail ? { name, ok, detail } : { name, ok });
    return ok;
  };

  let restored: PgliteClient | null = null;
  try {
    // 1. backup (dump → upload → read back → checksum → test-restore → verified)
    const manager = new BackupManager({ db: deps.db, store: deps.store, deviceId: deps.deviceId, nowMs: deps.nowMs, restoreAndCount });
    const before = await countAll(deps.db);
    const b = await manager.backupNow();
    if (!step("backup", b.ok, b.ok ? undefined : b.code)) return finish();
    const ref = (await manager.listVerified()).find((x) => x.backupId === b.backupId);

    // 2. wipe: the drill works on a copy, so the founder's real data is never touched.
    step("wipe", true, "restoring into a fresh database");

    // 3. restore from Drive into the fresh database
    const down = ref?.driveFileId ? await deps.store.download(ref.driveFileId) : null;
    const want = await deps.db.query<{ checksum: string }>("select checksum from backups where backup_id = $1", [b.backupId]);
    const intact = !!down && down.ok && (await sha256Hex(down.value.bytes)) === want.rows[0]?.checksum;
    if (!step("restore", intact, intact ? undefined : "backup not readable") || !down || !down.ok) return finish();
    restored = await PgliteClient.loadFromDump(new Blob([down.value.bytes as unknown as BlobPart]));

    // 4. compare row counts, table by table
    const after = await countAll(restored);
    const same = JSON.stringify(after) === JSON.stringify(before);
    if (!step("compare", same, same ? undefined : "row counts differ")) return finish();

    // 5. the one reply-capture test email (GC-J1), to the founder's own test address only
    const sent = await deps.gmail.sendRaw(
      buildRawMessage({
        from: deps.founderAddress,
        to,
        subject: "Weekly drill: reply-capture test",
        text: "This is your weekly data-safety drill. Reply to this email to check that replies are captured.",
        messageId: newMessageId(deps.founderAddress, `weekly-${deps.nowMs()}`),
        gtmId: `weekly-${deps.nowMs()}`,
        dateMs: deps.nowMs(),
      }),
    );
    if (sent.ok) emails.push({ to, path: "GC-J1" });
    step("reply_capture_test_email", sent.ok, sent.ok ? undefined : sent.code);
    return finish();
  } finally {
    await restored?.close();
    if (mode === "dry_run") await deps.db.close();
  }

  function finish(): WeeklyDrillReport {
    return { mode, ok: steps.length === 5 && steps.every((s) => s.ok), steps, liveCalls: deps.liveCalls(), aiCalls: 0, emails };
  }
}
