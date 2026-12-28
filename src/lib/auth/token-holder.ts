/**
 * Google access that follows the founder from page to page (D273). Every page of the app is its own
 * page load, and a token kept in one page's memory is gone on the next, so backups and reply checks
 * had no access anywhere but the page where "Sign in with Google" was pressed. The service worker
 * keeps the token in its own memory between pages. Memory only, never written anywhere (GC-G4):
 * the browser ends an idle worker by itself, sign-out clears it, and it never outlives the token.
 */
import type { GoogleToken } from "./token";
import { isExpiredToken } from "./token";

/** The sign-in token (Drive backups) and the Gmail token (send and read), kept apart as on the page. */
export interface HeldTokens {
  signin: GoogleToken | null;
  gmail: GoogleToken | null;
}

interface WorkerLike {
  postMessage(message: unknown, transfer?: Transferable[]): void;
}

const NONE: HeldTokens = { signin: null, gmail: null };

function valid(t: unknown, atMs: number): GoogleToken | null {
  const x = t as Partial<GoogleToken> | null;
  if (!x || typeof x.accessToken !== "string" || typeof x.email !== "string" || typeof x.expiresAtMs !== "number" || !Array.isArray(x.scopes)) return null;
  return isExpiredToken(x as GoogleToken, atMs) ? null : (x as GoogleToken);
}

export function createTokenHolder(worker: () => WorkerLike | null, o: { nowMs: () => number; timeoutMs?: number }) {
  return {
    /** What an earlier page left; nothing when there is no worker or it does not answer in time. */
    async read(): Promise<HeldTokens> {
      const w = worker();
      if (!w) return NONE;
      const ch = new MessageChannel();
      try {
        const got = await new Promise<Partial<HeldTokens> | null>((resolve) => {
          const timer = setTimeout(() => resolve(null), o.timeoutMs ?? 1_000);
          ch.port1.onmessage = (e: MessageEvent) => {
            clearTimeout(timer);
            resolve(e.data as Partial<HeldTokens>);
          };
          w.postMessage({ type: "gtm-token-get" }, [ch.port2]);
        });
        return { signin: valid(got?.signin, o.nowMs()), gmail: valid(got?.gmail, o.nowMs()) };
      } finally {
        ch.port1.close();
      }
    },
    put(tokens: HeldTokens): void {
      worker()?.postMessage({ type: "gtm-token-put", tokens });
    },
    clear(): void {
      worker()?.postMessage({ type: "gtm-token-clear" });
    },
  };
}
/** Only the account remembered on this browser may use what an earlier page left (D277). */
export function ownedBy(held: HeldTokens, email: string | null): HeldTokens {
  const own = (t: GoogleToken | null) => (t && email && t.email.toLowerCase() === email.toLowerCase() ? t : null);
  return { signin: own(held.signin), gmail: own(held.gmail) };
}

export type TokenHolder = ReturnType<typeof createTokenHolder>;

/** The worker controlling this page, or null (first visit, or a browser without one). */
export const pageWorker = (): WorkerLike | null => (typeof navigator !== "undefined" && "serviceWorker" in navigator ? navigator.serviceWorker.controller : null);
