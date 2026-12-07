/**
 * The "?" shortcut sheet (BP-24, F-S1-11, D572, D578). Lists the app's keys: the global ones
 * (command menu, this sheet) and the review deck's (BP-08's shortcut registry, with the founder's
 * remaps from user_settings), showing a remapped key as remapped and turned-off keys as off.
 * "?" typed in a text field types normally.
 */
import type { Platform } from "./commands";

export interface SheetRow {
  action: string;
  key: string | null;
  remapped: boolean;
}

export function shortcutSheet(opts: {
  enabled: boolean;
  keys: Readonly<Record<string, string>>;
  defaults?: Readonly<Record<string, string>>;
}): SheetRow[] {
  const defaults = opts.defaults ?? opts.keys;
  return Object.keys(defaults).map((action) => {
    const key = opts.keys[action] ?? defaults[action];
    return { action, key: opts.enabled ? key : null, remapped: opts.enabled && key !== defaults[action] };
  });
}

export function globalShortcuts(platform: Platform): { label: string; key: string }[] {
  return [
    { label: "Open the command menu", key: platform === "mac" ? "⌘K" : "Ctrl+K" },
    { label: "Show this list of shortcuts", key: "?" },
  ];
}

interface TargetLike {
  tagName?: string;
  isContentEditable?: boolean;
}

export function isTypingTarget(t: TargetLike | null | undefined): boolean {
  if (!t) return false;
  if (t.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes((t.tagName ?? "").toUpperCase());
}

export function isHelpKey(ev: { key: string; metaKey?: boolean; ctrlKey?: boolean; altKey?: boolean; target?: TargetLike | null }): boolean {
  return ev.key === "?" && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !isTypingTarget(ev.target);
}
