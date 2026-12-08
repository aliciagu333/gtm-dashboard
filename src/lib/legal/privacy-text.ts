/**
 * The one copy of the "who processes your data" words (SEC-49, D118). The BP-09b /privacy page
 * and the setup data-use notice both render these strings; never write a second copy.
 * Processors: Anthropic (AI, with the founder's own key) and Google (sign-in, Gmail, Drive).
 * The makers of the app receive nothing: there is no server of ours.
 */

/** Privacy page: who processes what. Paragraphs are separated by a blank line. */
export const PRIVACY_TEXT = [
  "Two companies process your data, each under its own terms, and only because you connect them.",
  "Anthropic runs the AI (Claude). Your browser sends research and drafting requests straight to Anthropic with your own key, and Anthropic processes the text in each request, such as public facts about a company and your draft.",
  "Google signs you in and holds your Gmail and Drive. Gmail sends the emails you approve, and the app reads replies from your Gmail so they show up here. Drive keeps your backups in a private app folder.",
  "We, the makers of this app, never receive any of it: there is no server of ours in between.",
].join("\n\n");

/** Setup data-use notice, "Who handles it" (F-S1-08). */
export const DATA_USE_NOTICE =
  "Anthropic processes AI requests made with your own key. Google holds your Gmail and your Drive backup: Gmail sends the emails you approve and reads replies, and Drive keeps your backups. We, the makers of this app, receive nothing.";
