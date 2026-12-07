/**
 * The optional Reply watcher (D164, ARCHITECTURE_V2_INTEGRITY §5, SEC-54). A small Google Apps
 * Script the founder copies into their own Google account. While the laptop is closed it looks
 * at recent Inbox + Spam mail on Google's servers, finds threads that carry our `X-GTM-Id`
 * header and got an answer from someone else, and labels them "GTM ▸ Replied" (and important).
 *
 * - Its ONLY output is Gmail labels: the app holds gmail.readonly + drive.appdata, so it cannot
 *   read anything else the script writes. A heartbeat label whose name carries the last run time
 *   (UTC minute) is replaced on every run.
 * - On open the app reads the labels first: it stores the heartbeat time on the mailbox row
 *   (bookkeeping, not a founder change) and captures flagged threads through the same reply
 *   capture as the 60 s check (source "watcher"), which only stores replies to our sends.
 * - The watcher is a speed-up, never a dependency: every send still checks Gmail first. Silence
 *   for 30 minutes shows a warning in plain words.
 * - Never throws for an expected Gmail failure; no date is built from the system clock here
 *   (CC-25): times are epoch ms passed in by the caller.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import type { GmailAdapter } from "./gmail";
import { getMailbox, updateMailboxHealth } from "./mailbox";
import { captureMessages } from "./reply-check";

export const WATCHER_REPLIED_LABEL = "GTM ▸ Replied";
export const WATCHER_HEARTBEAT_PREFIX = "GTM ▸ Watcher ran ";
/** No heartbeat for this long: the founder sees a warning (SEC-54). */
export const WATCHER_SILENT_MS = 30 * 60_000;
/** "Check it works" counts the watcher as running when it ran within this window. */
export const WATCHER_SETUP_WAIT_MS = 5 * 60_000;
/** How far back the app looks for threads the watcher flagged. */
const FLAGGED_LOOKBACK = "7d";

const MIN = 60_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** UTC "YYYY-MM-DDTHH:mmZ" from epoch ms, without constructing a Date (civil-from-days). */
function utcMinute(ms: number): string {
  const days = Math.floor(ms / 86_400_000);
  const rem = ms - days * 86_400_000;
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  const hh = Math.floor(rem / 3_600_000);
  const mm = Math.floor((rem % 3_600_000) / MIN);
  return `${String(y).padStart(4, "0")}-${pad(m)}-${pad(d)}T${pad(hh)}:${pad(mm)}Z`;
}

/** The heartbeat label name for a run at `ms`, e.g. "GTM ▸ Watcher ran 2026-12-07T17:00Z". */
export function heartbeatLabelName(ms: number): string {
  return `${WATCHER_HEARTBEAT_PREFIX}${utcMinute(ms)}`;
}

const HEARTBEAT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})Z$/;

/** The latest heartbeat time (minute precision) among label names, or null. Malformed names are ignored. */
export function parseHeartbeat(labelNames: string[]): number | null {
  let latest: number | null = null;
  for (const name of labelNames) {
    if (!name.startsWith(WATCHER_HEARTBEAT_PREFIX)) continue;
    const rest = name.slice(WATCHER_HEARTBEAT_PREFIX.length).trim();
    const m = HEARTBEAT_RE.exec(rest);
    if (!m) continue;
    const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00.000Z`);
    // Round-trip check rejects impossible dates such as 31 February.
    if (!Number.isFinite(t) || utcMinute(t) !== rest) continue;
    if (latest === null || t > latest) latest = t;
  }
  return latest;
}

/** A duration in plain words: "1 min", "45 min", "3 hours", "2 days". */
function ago(msVal: number): string {
  const mins = Math.max(1, Math.floor(msVal / MIN));
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return hours === 1 ? "1 hour" : `${hours} hours`;
  return `${Math.floor(hours / 24)} days`;
}

export type WatcherState = "not_set_up" | "running" | "silent";

/** What Settings → Sending shows about the Reply watcher. */
export function watcherStatus(lastRunMs: number | null, nowMs: number): { state: WatcherState; words: string } {
  if (lastRunMs === null) return { state: "not_set_up", words: "Reply watcher not set up. It's optional: sends always check Gmail first." };
  const since = Math.max(0, nowMs - lastRunMs);
  if (since < WATCHER_SILENT_MS) {
    return { state: "running", words: since < MIN ? "Reply watcher last ran just now" : `Reply watcher last ran ${ago(since)} ago` };
  }
  return { state: "silent", words: `Reply watcher hasn't run for ${ago(since)}. Sends still check Gmail first.` };
}

export interface WatcherRead {
  lastRunMs: number | null;
  /** Replies captured from threads the watcher flagged. */
  flagged: number;
  ok: boolean;
}

/**
 * Read the watcher's labels (on open, before anything else): store the heartbeat time and
 * capture replies on flagged threads. A Gmail error returns ok:false with the stored time.
 */
export async function readWatcher(db: Db, mailboxId: string, gmail: GmailAdapter, _opts: { nowMs: number }): Promise<WatcherRead> {
  const m = await getMailbox(db, mailboxId);
  if (!m) return { lastRunMs: null, flagged: 0, ok: false };
  const stored = m.watcherLastRunAtMs;
  const labels = await gmail.listLabels();
  if (!labels.ok) return { lastRunMs: stored, flagged: 0, ok: false };

  const seen = parseHeartbeat(labels.data.map((l) => l.name));
  let lastRunMs = stored;
  if (seen !== null && seen !== stored) {
    await updateMailboxHealth(db, mailboxId, "watcher", async (tx) => {
      await tx.query("update mailboxes set watcher_last_run_at = to_timestamp($2::double precision / 1000) where id = $1", [mailboxId, seen]);
    });
    lastRunMs = seen;
  } else if (seen !== null) {
    lastRunMs = seen;
  }

  if (!labels.data.some((l) => l.name === WATCHER_REPLIED_LABEL)) return { lastRunMs, flagged: 0, ok: true };
  const found = await gmail.search(`(in:inbox OR in:spam) label:"${WATCHER_REPLIED_LABEL}" newer_than:${FLAGGED_LOOKBACK}`, 200);
  if (!found.ok) return { lastRunMs, flagged: 0, ok: false };
  const cap = await captureMessages(db, m, gmail, found.data, "watcher");
  return { lastRunMs, flagged: cap.replies.length, ok: cap.ok };
}

const HELP_NOT_RUNNING =
  "We haven't seen the Reply watcher run yet. Check that the script is saved and that you ran setup once so its trigger is on, then press Check it works again in a few minutes.";
const HELP_NO_GMAIL = "We couldn't reach Gmail to check the Reply watcher. Try Check it works again in a minute.";

function pressId(): string {
  const a = new Uint8Array(8);
  globalThis.crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** WATCHER.setup "Check it works": reads the labels, then records the press (one audit row). */
export async function confirmWatcher(
  db: Db,
  ctx: ActionContext,
  input: { mailboxId: string; gmail: GmailAdapter; nowMs: number },
): Promise<ActionResult<{ running: boolean; lastRunMs: number | null; help: string | null }>> {
  if (ctx.role !== "owner") return runAction(db, ctx, { name: "watcher.setup.check", idempotencyId: "denied", run: async () => ({ running: false, lastRunMs: null, help: null }) });
  const w = await readWatcher(db, input.mailboxId, input.gmail, { nowMs: input.nowMs });
  const running = w.lastRunMs !== null && input.nowMs - w.lastRunMs < WATCHER_SETUP_WAIT_MS;
  const help = running ? null : w.ok ? HELP_NOT_RUNNING : HELP_NO_GMAIL;
  return runAction(db, ctx, {
    name: "watcher.setup.check",
    idempotencyId: `watcher.setup.check:${input.mailboxId}:${input.nowMs}:${pressId()}`,
    subject: input.mailboxId,
    run: async () => ({ running, lastRunMs: w.lastRunMs, help }),
  });
}

/**
 * The Apps Script the founder pastes into script.google.com. It only touches the founder's own
 * Gmail (labels and the important marker); nothing leaves their Google account.
 */
export const REPLY_WATCHER_SCRIPT = `// GTM Reply watcher. Free, runs on Google's servers in your own Google account.
// It only adds Gmail labels. It never sends, deletes or shares anything.
var REPLIED_LABEL = ${JSON.stringify(WATCHER_REPLIED_LABEL)};
var HEARTBEAT_PREFIX = ${JSON.stringify(WATCHER_HEARTBEAT_PREFIX)};
var MAX_THREADS = 100;

// Run this once. It makes Google run the watcher every minute.
function setup() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'run') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('run').timeBased().everyMinutes(1).create();
  run();
}

function run() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(0)) return; // the previous run is still going
  try {
    var me = Session.getActiveUser().getEmail().toLowerCase();
    // Personal Gmail has a smaller daily allowance: work every 2 minutes there.
    var personal = /@(gmail|googlemail)\\.com$/.test(me);
    if (personal && Number(Utilities.formatDate(new Date(), 'UTC', 'm')) % 2 === 1) return;

    var replied = GmailApp.getUserLabelByName(REPLIED_LABEL) || GmailApp.createLabel(REPLIED_LABEL);
    var threads = GmailApp.search('in:inbox OR in:spam newer_than:1d', 0, MAX_THREADS);
    threads.forEach(function (thread) {
      if (thread.getLabels().some(function (l) { return l.getName() === REPLIED_LABEL; })) return;
      var ours = false;
      var answered = false;
      thread.getMessages().forEach(function (message) {
        if (message.getHeader('X-GTM-Id')) { ours = true; return; }
        // A later message from someone else is a reply to one of our emails.
        if (ours && message.getFrom().toLowerCase().indexOf(me) === -1) answered = true;
      });
      if (answered) {
        thread.addLabel(replied);
        thread.markImportant();
      }
    });

    // Heartbeat: replace the old "last ran" label with one that says now (UTC minute).
    GmailApp.getUserLabels().forEach(function (l) {
      if (l.getName().indexOf(HEARTBEAT_PREFIX) === 0) l.deleteLabel();
    });
    GmailApp.createLabel(HEARTBEAT_PREFIX + Utilities.formatDate(new Date(), 'UTC', "yyyy-MM-dd'T'HH:mm'Z'"));
  } finally {
    lock.releaseLock();
  }
}
`;

/** Setup steps for a non-technical founder (Settings → Sending → Reply watcher). */
export const WATCHER_GUIDE_STEPS: string[] = [
  "The Reply watcher is optional and free. It runs on Google's servers, so it spots replies even while your laptop is closed.",
  "Open script.google.com, signed in with the same Google account you connected here.",
  "Press New project, delete what's there, and paste the script you copied from this page.",
  "Press Save (the disk icon).",
  "Pick setup in the list next to Run, then press Run. Google asks you to allow it: choose your account, and on the \"Google hasn't verified this app\" screen press Advanced, then Go to the project. This is your own script, in your own account.",
  "Come back here and press Check it works. It can take up to 2 minutes to show it ran.",
];
