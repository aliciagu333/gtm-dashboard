/**
 * The change notice (D400, UI-04): after every committed action-wrapper write, one message on
 * the `db:changed` BroadcastChannel names the tables written and the subject ids, never a body.
 * The deck and lists in every tab re-read the local database on it; "Already reviewed" listens
 * to the same channel.
 */
export const CHANGE_CHANNEL = "db:changed";

export interface ChangeNotice {
  tables: string[];
  ids: string[];
}

interface ChannelLike {
  postMessage(d: unknown): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  close(): void;
}
/** A real BroadcastChannel or a test stand-in with the same three members. */
export type ChangeChannel = ChannelLike | BroadcastChannel;
const asLike = (c: ChangeChannel): ChannelLike => c as unknown as ChannelLike;

let channel: ChannelLike | null = null;

function defaultChannel(): ChannelLike | null {
  if (channel) return channel;
  if (typeof BroadcastChannel === "undefined") return null;
  channel = new BroadcastChannel(CHANGE_CHANNEL) as unknown as ChannelLike;
  // Node (tests, tooling) keeps a process alive while a BroadcastChannel is open; never hold it.
  (channel as unknown as { unref?: () => void }).unref?.();
  return channel;
}

const localSubs = new Set<(n: ChangeNotice) => void>();

/** Publish one notice: to other tabs over the channel and to this tab's own subscribers. */
export const publishChanges = Object.assign(
  (n: ChangeNotice): void => {
    const clean: ChangeNotice = { tables: [...new Set(n.tables)].sort(), ids: [...new Set(n.ids)] };
    try {
      defaultChannel()?.postMessage(clean);
    } catch {
      // a closed channel never blocks a committed write
    }
    for (const f of localSubs) f(clean);
  },
  {
    /** Tests and the app shell: use this channel instead of the default one. */
    useChannel(c: ChangeChannel | null): void {
      channel = c ? asLike(c) : null;
    },
  },
);

function isNotice(d: unknown): d is ChangeNotice {
  if (!d || typeof d !== "object") return false;
  const x = d as Record<string, unknown>;
  return Array.isArray(x.tables) && x.tables.every((t) => typeof t === "string") && (x.ids === undefined || Array.isArray(x.ids));
}

/** Listen for notices from other tabs (over the channel) and this tab. Returns a stop function. */
export function subscribeChanges(fn: (n: ChangeNotice, from: { local: boolean }) => void, opts: { channel?: ChangeChannel } = {}): () => void {
  const ch = opts.channel ? asLike(opts.channel) : (typeof BroadcastChannel !== "undefined" ? (new BroadcastChannel(CHANGE_CHANNEL) as unknown as ChannelLike) : null);
  const onMsg = (e: { data: unknown }): void => {
    if (isNotice(e.data)) fn({ tables: e.data.tables, ids: (e.data.ids ?? []).filter((i): i is string => typeof i === "string") }, { local: false });
  };
  if (ch) ch.onmessage = onMsg;
  const local = (n: ChangeNotice): void => fn(n, { local: true });
  if (!opts.channel) localSubs.add(local);
  return () => {
    localSubs.delete(local);
    if (ch) {
      ch.onmessage = null;
      ch.close();
    }
  };
}

const WRITE_RE = /\b(?:insert\s+into|update|delete\s+from)\s+("?)([a-z_][a-z0-9_]*)\1/gi;

/** Tables a SQL statement writes (insert, update, delete targets). */
export function tablesWritten(sql: string): string[] {
  const out: string[] = [];
  for (const m of sql.matchAll(WRITE_RE)) {
    const t = m[2].toLowerCase();
    if (t !== "set" && !out.includes(t)) out.push(t);
  }
  return out;
}
