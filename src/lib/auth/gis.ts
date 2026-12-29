/**
 * Real Google Identity Services token flow (client-only). Loads the GIS script, opens the
 * token pop-up from the user's click, and resolves with the raw response for
 * interpretTokenResponse to judge. The profile (email, name) is read from the non-sensitive
 * userinfo endpoint on an allowlisted host. Tokens are never stored here — the caller holds
 * them in memory only.
 */
export interface GisResult {
  resp: unknown;
  accountEmail: string | null;
  name: string | null;
  /** userinfo's `hd` (Workspace domain; absent for a personal account) and `email_verified` (D640). */
  hd?: string | null;
  emailVerified?: boolean;
}

interface TokenClient {
  requestAccessToken(): void;
}
interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (resp: unknown) => void;
    error_callback?: (err: unknown) => void;
  }): TokenClient;
}

function gis(): GoogleOAuth2 | null {
  const g = (window as unknown as { google?: { accounts?: { oauth2?: GoogleOAuth2 } } }).google;
  return g?.accounts?.oauth2 ?? null;
}

/**
 * True only for a real Google OAuth client ID. Builds without one carry an empty value or the
 * deploy file's placeholder (D257), and Google then refuses the pop-up with no clear message.
 */
export function isRealClientId(id: string): boolean {
  return /^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(id);
}

export async function loadGisScript(): Promise<void> {
  if (gis()) return;
  await new Promise<void>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://accounts.google.com/gsi/client";
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Could not load Google sign-in."));
    document.head.appendChild(s);
  });
}

export async function requestGoogleToken(clientId: string, scopes: string[]): Promise<GisResult> {
  try {
    await loadGisScript();
  } catch {
    // Returned, not thrown: a throw left "Connect Gmail" doing nothing at all (D279).
    return { resp: { type: "script_failed" }, accountEmail: null, name: null };
  }
  const oauth2 = gis();
  if (!oauth2) return { resp: { type: "popup_failed_to_open", message: "Google sign-in unavailable" }, accountEmail: null, name: null };

  const resp = await new Promise<Record<string, unknown>>((resolve) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: scopes.join(" "),
      callback: (r) => resolve(r as Record<string, unknown>),
      error_callback: (e) => resolve(e as Record<string, unknown>),
    });
    client.requestAccessToken();
  });

  let accountEmail: string | null = null;
  let name: string | null = null;
  let hd: string | null = null;
  let emailVerified = false;
  if (resp && typeof resp.access_token === "string") {
    try {
      const u = await fetch("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${resp.access_token}` },
      });
      if (u.ok) {
        const j = (await u.json()) as { email?: string; name?: string; hd?: string; email_verified?: boolean };
        accountEmail = j.email ?? null;
        name = j.name ?? null;
        hd = j.hd ?? null;
        emailVerified = j.email_verified === true;
      }
    } catch {
      /* profile is best-effort; the token itself is already judged by the caller */
    }
  }
  return { resp, accountEmail, name, hd, emailVerified };
}
