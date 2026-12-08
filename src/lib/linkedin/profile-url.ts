// BP-14 (D101, AI-44): the profile URL is used only to open a tab the founder asked for. It comes
// only from a link the founder entered or the company's own site linked, and only a plain
// www.linkedin.com/in/<name>/ profile path is used: never a shortener, a search or cache link, a
// company page or a sub-page. Nothing is fetched.

export type LinkedInUrlOrigin = "founder_entered" | "public_page_link";
const ALLOWED_ORIGINS: readonly string[] = ["founder_entered", "public_page_link"];
const PROFILE_PATH = /^\/in\/([A-Za-z0-9-]{2,100})\/?$/;

/** The canonical profile URL, or null when it may not be used. */
export function profileUrlFor(p: { linkedinUrl: string | null | undefined; origin: string | null | undefined }): string | null {
  if (!p.linkedinUrl || !p.origin || !ALLOWED_ORIGINS.includes(p.origin)) return null;
  let u: URL;
  try {
    u = new URL(p.linkedinUrl.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  if (u.hostname !== "www.linkedin.com" && u.hostname !== "linkedin.com") return null;
  if (u.username || u.password || u.port || u.search || u.hash) return null;
  const m = PROFILE_PATH.exec(u.pathname);
  if (!m) return null;
  return `https://www.linkedin.com/in/${m[1].toLowerCase()}/`;
}
