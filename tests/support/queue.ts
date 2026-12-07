import type { Db } from "./db";

// BP-08 test helpers: queue items, a fake BroadcastChannel pair (two tabs), and real-shaped
// keyboard events for the shortcut handler (UI-87: tests drive the handler with key events that
// carry target, repeat and isComposing, like a browser would).
export type ItemKind = "draft" | "reply" | "brief" | "linkedin";

export interface QueueItemFixture {
  id: string;
  kind: ItemKind;
  recommendation: number;
  version: number;
  accountId: string;
  sends: number;
}

export function items(spec: Partial<Record<ItemKind, number>>): QueueItemFixture[] {
  const out: QueueItemFixture[] = [];
  let n = 0;
  for (const kind of ["draft", "reply", "brief", "linkedin"] as const) {
    for (let i = 0; i < (spec[kind] ?? 0); i++) {
      n++;
      out.push({ id: `${kind}-${i + 1}`, kind, recommendation: (n * 37) % 100, version: 1, accountId: `acc-${n}`, sends: kind === "draft" ? 1 : 0 });
    }
  }
  return out;
}

/** In-memory BroadcastChannel stand-in shared by every instance with the same name. */
export function channelHub() {
  const subs = new Map<string, Set<(d: unknown) => void>>();
  class FakeChannel {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    private readonly fn = (d: unknown) => this.onmessage?.({ data: d });
    constructor(readonly name: string) {
      if (!subs.has(name)) subs.set(name, new Set());
      subs.get(name)!.add(this.fn);
    }
    postMessage(d: unknown) {
      for (const f of subs.get(this.name) ?? []) if (f !== this.fn) f(structuredClone(d));
    }
    close() {
      subs.get(this.name)?.delete(this.fn);
    }
  }
  return { FakeChannel: FakeChannel as unknown as typeof BroadcastChannel };
}

export interface KeyEv {
  key: string;
  repeat?: boolean;
  isComposing?: boolean;
  target?: { tagName: string; isContentEditable?: boolean; role?: string | null };
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  preventDefault?: () => void;
}

export const deckTarget = { tagName: "SECTION", role: "region" };
export const key = (k: string, extra: Partial<KeyEv> = {}): KeyEv => ({ key: k, target: deckTarget, preventDefault: () => {}, ...extra });

// ---- database seeds for the deck (BP-07's sequences on BP-05a/06 accounts). A builder may widen
// these helpers (D145), never an assertion.
export async function seedDeck(db: Db, n: number, opts: { stage?: string } = {}) {
  // BP-07's helpers load lazily so the pure BP-08 tests run without BP-07 (D402).
  const { seedAccount, seedLegalIdentity } = await import("./drafting");
  const ids: Array<{ accountId: string; sequenceId: string; stepId: string }> = [];
  let ws = "";
  for (let i = 0; i < n; i++) {
    const s = await seedAccount(db, { status: "awaiting_owner", domain: `acc${i}.example.com` });
    ws = s.ws;
    if (i === 0) await seedLegalIdentity(db, s.ws);
    const seq = (await db.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'ready') returning id", [s.ws, s.accountId])).rows[0].id;
    const step = (
      await db.query<{ id: string }>(
        "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, $3, 1, 0, 'email', 'ready', $4) returning id",
        [s.ws, seq, s.personId, `deck-${i}`],
      )
    ).rows[0].id;
    ids.push({ accountId: s.accountId, sequenceId: seq, stepId: step });
  }
  void opts;
  return { ws, ids };
}
