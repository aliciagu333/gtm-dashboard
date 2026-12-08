/**
 * The command menu (BP-24, F-S1-11, D572): ⌘K on a Mac, Ctrl+K elsewhere, with the browser's own
 * shortcut prevented (Firefox's search bar, Chromium's address bar). It lists only what the role
 * may do (src/lib/ui/permissions.ts can()), and nothing that approves or sends in the sample.
 * Commands only navigate or open a panel; every change still goes through its own screen.
 */
import { can, type Role } from "../ui/permissions";
import type { AppMode } from "../auth/mode";
import { settingsHref } from "../contracts/routes";
import { DEFAULT_PRIVACY_PATH } from "../public/links";

export type Platform = "mac" | "other";

export interface Command {
  id: string;
  label: string;
  /** The permission (PERMISSIONS map) the role needs. */
  permission: string;
  href?: string;
  /** A panel opened in place, by id (the shell handles it). */
  run?: "shortcuts";
  keywords?: string;
}

const ALL: readonly Command[] = [
  { id: "go.today", label: "Go to Today", permission: "navigate", href: "/", keywords: "home needs you" },
  { id: "go.accounts", label: "Go to Accounts", permission: "navigate", href: "/accounts", keywords: "companies list" },
  { id: "go.review", label: "Review what is waiting for your approval", permission: "approve_sequence", href: "/", keywords: "approve deck draft" },
  { id: "go.settings", label: "Open Settings", permission: "open_settings", href: "/settings" },
  { id: "go.key", label: "Add or change your Claude key", permission: "open_settings", href: settingsHref("keys"), keywords: "ai anthropic" },
  { id: "go.sending", label: "Connect Gmail and check sending", permission: "authorize_mailbox", href: "/settings", keywords: "mail send" },
  { id: "go.setup", label: "Change your setup", permission: "open_settings", href: "/setup", keywords: "onboarding stage" },
  { id: "go.data", label: "Where your data lives", permission: "navigate", href: "/data", keywords: "backup restore export" },
  { id: "go.privacy", label: "Read the privacy policy", permission: "navigate", href: DEFAULT_PRIVACY_PATH },
  { id: "open.shortcuts", label: "Show keyboard shortcuts", permission: "navigate", run: "shortcuts", keywords: "keys help ?" },
  // Opened from Settings, where only a signed-in founder is (a visitor uses "Try with sample data").
  { id: "open.sample", label: "Try the sample company", permission: "open_settings", href: "/settings", keywords: "demo example" },
];

/** Approve and send never appear in the sample (GC-A1, D571). */
const APPROVE_OR_SEND = /approve|send|mailbox/;

export function commandsFor(role: Role, opts: { mode: AppMode }): Command[] {
  return ALL.filter((c) => can(role, c.permission) !== false)
    .filter((c) => opts.mode !== "sample" || !APPROVE_OR_SEND.test(c.permission))
    .filter((c) => opts.mode !== "sample" || c.id !== "open.sample");
}

/** Commands whose label or keywords hold every word typed. */
export function filterCommands(cmds: readonly Command[], query: string): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return cmds.filter((c) => {
    const hay = `${c.label} ${c.keywords ?? ""}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export interface KeyLike {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  preventDefault?: () => void;
}

export function platformOf(nav: { platform?: string; userAgent?: string } | undefined): Platform {
  const p = `${nav?.platform ?? ""} ${nav?.userAgent ?? ""}`;
  return /Mac|iPhone|iPad/i.test(p) ? "mac" : "other";
}

export function isCommandMenuKey(ev: KeyLike, platform: Platform): boolean {
  if (ev.key.toLowerCase() !== "k" || ev.altKey || ev.shiftKey) return false;
  return platform === "mac" ? !!ev.metaKey && !ev.ctrlKey : !!ev.ctrlKey && !ev.metaKey;
}

/** Opens the menu and stops the browser's own shortcut from winning. */
export function onCommandMenuKey(ev: KeyLike, platform: Platform, open: () => void): boolean {
  if (!isCommandMenuKey(ev, platform)) return false;
  ev.preventDefault?.();
  open();
  return true;
}
