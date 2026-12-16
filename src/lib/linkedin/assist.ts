// BP-14 GC-H2 and flow (b), app side: assisted paste is off by default, on only after the risk
// notice is accepted, Chromium only, capped per day (default 15, 0–30), and copy-and-open always
// works. The app hands the extension one pending message with the cap and today's count; the
// app's linkedin_actions is the source of truth for the count (D490).

export const NOTICE_VERSION = "li-risk-2026-12";
export const DEFAULT_DAILY_CAP = 15;
export const MAX_DAILY_CAP = 30;

/** LINKEDIN_HELPER "Risk notice copy", word for word. */
export const RISK_NOTICE = {
  title: "Turn on assisted paste?",
  paragraphs: (cap: number): string[] => [
    "This puts your approved message into the LinkedIn message box you have open. You still read it and press Send yourself.",
    "LinkedIn's rules ban automated activity and some browser extensions, and LinkedIn checks browsers for extensions. Using this helper could get your LinkedIn account restricted, and we can't prevent that.",
    `It never sends, connects or reads your LinkedIn pages. It's limited to ${cap} pastes a day, and "Copy and open" always works without it.`,
  ],
  body: (cap: number): string => RISK_NOTICE.paragraphs(cap).join("\n"),
  checkbox: "I understand the risk to my LinkedIn account.",
  accept: "Turn on",
  decline: "Keep it off",
} as const;

export const PASTE_REMINDER = "Pasted. Check it, then press Send yourself.";
export const PASTED_STATUS = "Pasted — press Send, then Mark sent";
export const READY_STATUS = "Ready: open LinkedIn and press the icon (or its shortcut) with the cursor in the message box.";

export type BrowserFamily = "chromium" | "firefox" | "webkit" | "other";

export interface AssistState {
  noticeAccepted: boolean;
  extensionInstalled: boolean;
  browser: BrowserFamily;
  cap: number;
  pastesToday: number;
}

/** Copy-and-open is always offered; "Paste for me" only when every condition holds (GC-H2). */
export function offeredActions(s: AssistState): { copyOpen: true; pasteForMe: boolean } {
  const pasteForMe = s.noticeAccepted && s.extensionInstalled && s.browser === "chromium" && s.cap > 0 && s.pastesToday < s.cap;
  return { copyOpen: true, pasteForMe };
}

export interface PendingMessage {
  type: "pending";
  stepId: string;
  text: string;
  cap: number;
  todayCount: number;
}

/** The one message the app hands the extension; trailing newlines are stripped so an inserted
 * line break can never trigger LinkedIn's Enter-to-send. */
export function buildPending(i: { stepId: string; text: string; cap: number; todayCount: number }): PendingMessage {
  return { type: "pending", stepId: i.stepId, text: i.text.replace(/[\r\n]+$/, ""), cap: i.cap, todayCount: i.todayCount };
}

/** Browser family from the user agent (assisted paste is Chromium only). */
export function browserFamily(ua: string): BrowserFamily {
  if (/Firefox\//.test(ua)) return "firefox";
  if (/(Chrome|Chromium|Edg)\//.test(ua)) return "chromium";
  if (/AppleWebKit\//.test(ua)) return "webkit";
  return "other";
}
