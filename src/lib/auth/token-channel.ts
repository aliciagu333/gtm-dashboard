/**
 * Share one Google token across tabs (UI-27). When one tab renews the token, the others use
 * it without opening a second pop-up. In the browser this is backed by BroadcastChannel; in
 * tests and the single-tab fallback it is an in-process bus. One renewal, shared everywhere.
 */
import type { GoogleToken } from "./token";

export interface TokenChannel {
  post(token: GoogleToken): void;
  onMessage(cb: (token: GoogleToken) => void): void;
  close(): void;
}

/** In-process pub/sub shared by MemoryTokenChannels in the same process (tests). */
export class MemoryBus {
  private listeners = new Set<(t: GoogleToken) => void>();
  publish(t: GoogleToken): void {
    for (const l of [...this.listeners]) l(t);
  }
  subscribe(l: (t: GoogleToken) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }
}

export class MemoryTokenChannel implements TokenChannel {
  readonly bus: MemoryBus;
  private unsub: Array<() => void> = [];
  constructor(bus?: MemoryBus) {
    this.bus = bus ?? new MemoryBus();
  }
  post(token: GoogleToken): void {
    this.bus.publish(token);
  }
  onMessage(cb: (token: GoogleToken) => void): void {
    this.unsub.push(this.bus.subscribe(cb));
  }
  close(): void {
    for (const u of this.unsub) u();
    this.unsub = [];
  }
}

/** A tab's shared view of the token. set() broadcasts; get() returns the latest seen. */
export class SharedToken {
  private token: GoogleToken | null = null;
  private needsPopup: Array<() => void> = [];
  constructor(private readonly channel: TokenChannel) {
    channel.onMessage((t) => {
      this.token = t;
    });
  }
  set(token: GoogleToken): void {
    this.token = token;
    this.channel.post(token);
  }
  get(): GoogleToken | null {
    return this.token;
  }
  /** Register a handler called only when a fresh pop-up is unavoidable (never on renewal share). */
  onNeedsPopup(cb: () => void): void {
    this.needsPopup.push(cb);
  }
  requestPopup(): void {
    for (const cb of this.needsPopup) cb();
  }
}

/** Browser factory: a token channel backed by BroadcastChannel (no-op bus if unavailable). */
export function browserTokenChannel(name = "gtm-token"): TokenChannel {
  const BC = (globalThis as { BroadcastChannel?: typeof BroadcastChannel }).BroadcastChannel;
  if (!BC) return new MemoryTokenChannel();
  const bc = new BC(name);
  return {
    post: (t) => bc.postMessage(t),
    onMessage: (cb) => {
      bc.onmessage = (e: MessageEvent) => cb(e.data as GoogleToken);
    },
    close: () => bc.close(),
  };
}
