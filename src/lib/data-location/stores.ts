/**
 * "Where your data lives" (F-S8-11, D641): the one registry of every place the app writes to or
 * loads from. The /data page renders this list, and a test diffs it against the CSP both ways, so
 * a store the page does not show, or a host the CSP does not allow, fails the build.
 * kind "writes": the app stores the founder's data there. kind "loads_only": the app only loads
 * from it or asks it a question; it keeps nothing of the founder's data.
 */
import { GRAPH_ORIGIN } from "@/lib/mail/outlook";
import { MS_LOGIN_ORIGIN } from "@/lib/auth/microsoft";

export type StoreKind = "writes" | "loads_only";

export interface DataStore {
  id: string;
  label: string;
  kind: StoreKind;
  /** CSP hosts this store is reached on (scheme + host). The device itself has none. */
  hosts: string[];
  /** What it holds, in plain words. */
  holds: string;
}

export const ANTHROPIC_DATA_TERMS = "https://privacy.anthropic.com/";

export const STORES: readonly DataStore[] = [
  {
    id: "device",
    label: "This device",
    kind: "writes",
    hosts: [],
    holds: "Your database (accounts, people, messages, settings) and your AI key, in this browser.",
  },
  {
    id: "drive",
    label: "Your Google Drive",
    kind: "writes",
    hosts: ["https://www.googleapis.com"],
    holds: "Encrypted backups, in the app's own hidden folder that only this app can read. If you share a workspace, also the team folder you create and share with the people you invite.",
  },
  {
    id: "gmail",
    label: "Your Gmail",
    kind: "writes",
    hosts: ["https://www.googleapis.com"],
    holds: "Emails you approve, sent from your own mailbox, and the replies you receive.",
  },
  {
    id: "outlook",
    label: "Your Outlook (if you connect it instead of Gmail)",
    kind: "writes",
    hosts: [GRAPH_ORIGIN],
    holds: "Emails you approve, sent from your own mailbox, and the replies you receive.",
  },
  {
    id: "anthropic",
    label: "Anthropic (with your own key)",
    kind: "writes",
    hosts: ["https://api.anthropic.com"],
    holds: "The text of each AI request, sent from your browser with your key, under Anthropic's data terms.",
  },
  {
    id: "google_signin",
    label: "Google sign-in",
    kind: "loads_only",
    hosts: ["https://accounts.google.com", "https://apis.google.com", "https://oauth2.googleapis.com"],
    holds: "Nothing. Google confirms who you are; the app keeps the sign-in in memory only.",
  },
  {
    id: "microsoft_signin",
    label: "Microsoft sign-in",
    kind: "loads_only",
    hosts: [MS_LOGIN_ORIGIN],
    holds: "Nothing. Microsoft confirms who you are when you connect Outlook; the app keeps that sign-in in memory only.",
  },
  {
    id: "google_picker",
    label: "Google file picker",
    kind: "loads_only",
    hosts: ["https://docs.google.com"],
    holds: "Nothing. Google's picker lets a teammate open the shared workspace folder you invited them to.",
  },
  {
    id: "dns",
    label: "Google public DNS",
    kind: "loads_only",
    hosts: ["https://dns.google"],
    holds: "Nothing. It looks up your sending domain's public email settings.",
  },
  {
    id: "fonts",
    label: "Google Fonts",
    kind: "loads_only",
    hosts: ["https://fonts.googleapis.com", "https://fonts.gstatic.com"],
    holds: "Nothing. It loads the typeface; Google sees your IP address when it does.",
  },
];

/** Plain words for a store's kind, shown next to each row. */
export function kindText(kind: StoreKind): string {
  return kind === "writes" ? "Stores your data" : "Loads only, sends nothing";
}

const hostOf = (v: string): string | null => {
  if (!/^https?:\/\//.test(v)) return null;
  try {
    const u = new URL(v);
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
};

/**
 * Both ways: every http(s) host in any CSP directive must belong to a store (else the page hides
 * it), and every store host must be allowed by the CSP (else the list names a place the app
 * cannot reach, or a planted store).
 */
export function diffStoresAgainstCsp(
  stores: readonly { hosts: readonly string[] }[],
  directives: Record<string, readonly string[]>,
): { missingFromPage: string[]; notInCsp: string[] } {
  const csp = new Set<string>();
  for (const values of Object.values(directives)) for (const v of values) {
    const h = hostOf(v);
    if (h) csp.add(h);
  }
  const listed = new Set<string>();
  for (const s of stores) for (const h of s.hosts) listed.add(hostOf(h) ?? h);
  return {
    missingFromPage: [...csp].filter((h) => !listed.has(h)).sort(),
    notInCsp: [...listed].filter((h) => !csp.has(h)).sort(),
  };
}

/** The sentence at the top of the list. */
export function dataLocationStatement(): string {
  return (
    "The app has no servers, so there is nothing on our servers: your data stays on this device, in your Google Drive " +
    "and your Gmail, and AI requests go to Anthropic with your own key (Anthropic's data terms: " +
    ANTHROPIC_DATA_TERMS +
    "). To keep your data somewhere else, use Export to move: download a backup file and open it on the new device."
  );
}
