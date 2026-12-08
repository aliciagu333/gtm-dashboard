// BP-14 flow (a): "Copy message and open LinkedIn" (F-S4-12). The clipboard is written first, then
// the profile tab opens with noopener (a navigation the founder asked for, GC-H1). The founder
// pastes and presses Send. Never throws (UI-14): every failure comes back as a message and the
// separate Copy / Open profile fallbacks (UI-57).

export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}
export type OpenFn = (url: string, target: string, features: string) => unknown;

export interface CopyOpenResult {
  copied: boolean;
  opened: boolean;
  /** One line for the live region. */
  message: string;
  fallback: { showText: boolean; copyButton: boolean; openButton: boolean };
}

export const COPIED_MESSAGE = "Copied. Paste it in the message box and press Send.";
export const COPIED_NO_PROFILE = "Copied. Open their LinkedIn profile, paste it in the message box and press Send.";
export const CLIPBOARD_BLOCKED = "Couldn't copy the message: your browser blocked the clipboard. Select the text below, or press Copy, then Open profile.";
export const POPUP_BLOCKED = "Copied, but the LinkedIn tab didn't open: your browser blocked the pop-up. Press Open profile.";

export function copyButtonLabel(profileUrl: string | null): string {
  return profileUrl ? "Copy message and open LinkedIn" : "Copy message";
}

/** Writes the clipboard; false when the API is missing, throws or rejects. */
export async function copyText(clipboard: ClipboardLike | undefined | null, text: string): Promise<boolean> {
  if (!clipboard || typeof clipboard.writeText !== "function") return false;
  try {
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Opens the profile in a new tab with noopener; false when blocked or it throws. The opener may
 * answer asynchronously (a browser returns null for every noopener open, so the screen's opener
 * checks whether the tab took focus instead). */
export async function openProfile(open: OpenFn | undefined | null, url: string): Promise<boolean> {
  if (!open) return false;
  try {
    const w = await Promise.resolve(open(url, "_blank", "noopener"));
    return w !== null && w !== false && w !== undefined;
  } catch {
    return false;
  }
}

export async function copyAndOpen(i: {
  text: string;
  profileUrl: string | null;
  clipboard: ClipboardLike | undefined | null;
  open: OpenFn | undefined | null;
}): Promise<CopyOpenResult> {
  const copied = await copyText(i.clipboard, i.text);
  if (!copied) {
    // The tab is not opened: it would take focus and the founder would lose the text.
    return { copied: false, opened: false, message: CLIPBOARD_BLOCKED, fallback: { showText: true, copyButton: true, openButton: i.profileUrl !== null } };
  }
  if (!i.profileUrl) {
    return { copied: true, opened: false, message: COPIED_NO_PROFILE, fallback: { showText: false, copyButton: false, openButton: false } };
  }
  const opened = await openProfile(i.open, i.profileUrl);
  if (!opened) {
    return { copied: true, opened: false, message: POPUP_BLOCKED, fallback: { showText: false, copyButton: true, openButton: true } };
  }
  return { copied: true, opened: true, message: COPIED_MESSAGE, fallback: { showText: false, copyButton: false, openButton: false } };
}
