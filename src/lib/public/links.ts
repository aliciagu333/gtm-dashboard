/**
 * Public links (BP-24, F-S1-12, D572). The privacy policy page is BP-09b's /privacy; the email
 * footer's privacy link (legal_identity.privacy_url, BP-07) defaults to it on the production
 * site, and the sign-up screen links it.
 */
export const DEFAULT_PRIVACY_PATH = "/privacy";
export const TERMS_PATH = "/terms";

/** The privacy policy URL on a site origin (no trailing slash doubled). */
export function defaultPrivacyUrl(siteOrigin: string): string {
  return `${siteOrigin.replace(/\/+$/, "")}${DEFAULT_PRIVACY_PATH}`;
}
