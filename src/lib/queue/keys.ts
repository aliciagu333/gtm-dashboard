/**
 * BP-08 verdict shortcuts (F-S3-07, WCAG 2.1.4). The handler acts only on the card that has
 * focus at key time (UI-42), never while typing or with a dialog open (UI-39), never on key
 * repeat or an IME composition (UI-41, UI-87), and locks until the worker acks so a held key or
 * a fast second press acts on exactly one card. Every key has a visible button doing the same
 * action; keys can be turned off or remapped in Settings.
 */
export type DeckAction = "approve" | "edit" | "skip" | "later" | "next" | "prev";
export type KeyMap = Record<DeckAction, string>;

export const DEFAULT_KEYS: KeyMap = { approve: "a", edit: "e", skip: "s", later: "l", next: "j", prev: "k" };

export const ACTION_LABELS: Record<DeckAction, string> = {
  approve: "Approve",
  edit: "Edit",
  skip: "Skip",
  later: "Later",
  next: "Next",
  prev: "Previous",
};

export interface KeyEventLike {
  key: string;
  repeat?: boolean;
  isComposing?: boolean;
  target?: { tagName?: string; isContentEditable?: boolean; role?: string | null; getAttribute?: (n: string) => string | null } | null;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  preventDefault?: () => void;
}

export interface FocusedCard {
  id: string;
  version: number;
}

export interface ShortcutDeps {
  settings: () => { enabled: boolean; keys: KeyMap | Record<string, string> };
  focusedCard: () => FocusedCard | null;
  dialogOpen: () => boolean;
  act: (action: DeckAction, card: FocusedCard) => Promise<void> | void;
}

const TYPING_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const TYPING_ROLES = new Set(["textbox", "combobox", "searchbox", "spinbutton"]);

export function isTypingTarget(t: KeyEventLike["target"]): boolean {
  if (!t) return false;
  if (t.tagName && TYPING_TAGS.has(t.tagName.toUpperCase())) return true;
  if (t.isContentEditable) return true;
  const role = t.role ?? t.getAttribute?.("role") ?? null;
  return role !== null && TYPING_ROLES.has(role);
}

export function createShortcutHandler(deps: ShortcutDeps): (e: KeyEventLike) => void {
  let locked = false;
  return (e) => {
    if (e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    if (locked) return;
    const s = deps.settings();
    if (!s.enabled || deps.dialogOpen() || isTypingTarget(e.target)) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const keys = s.keys as Record<string, string>;
    const action = (Object.keys(keys) as DeckAction[]).find((a) => keys[a] === k);
    if (!action) return;
    const card = deps.focusedCard();
    if (!card) return;
    e.preventDefault?.();
    locked = true;
    const target = { id: card.id, version: card.version };
    const unlock = (): void => {
      locked = false;
    };
    try {
      void Promise.resolve(deps.act(action, target)).then(unlock, unlock);
    } catch {
      unlock();
    }
  };
}

export type RemapResult = { ok: true; keys: KeyMap } | { ok: false; message: string };

/** One key per action; a key already in use by another action is refused. */
export function remapKey(keys: KeyMap, action: DeckAction, k: string): RemapResult {
  const next = k.trim().toLowerCase();
  if (next.length !== 1 || !/^[a-z0-9]$/.test(next)) return { ok: false, message: "Use one letter or digit." };
  const owner = (Object.keys(keys) as DeckAction[]).find((a) => a !== action && keys[a] === next);
  if (owner) return { ok: false, message: `Already used for ${ACTION_LABELS[owner]}` };
  return { ok: true, keys: { ...keys, [action]: next } };
}
