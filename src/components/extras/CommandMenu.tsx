"use client";

/**
 * ⌘K command menu and "?" shortcut sheet (BP-24, F-S1-11, D572). Both open from the keyboard on
 * every page (Ctrl+K off a Mac, the browser's own shortcut prevented) and from the Search button.
 * The menu lists only what the role may do; "?" typed in a field types normally.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { Role } from "@/lib/ui/permissions";
import type { AppMode } from "@/lib/auth/mode";
import { commandsFor, filterCommands, onCommandMenuKey, platformOf, type Command, type Platform } from "@/lib/cmdk/commands";
import { globalShortcuts, isHelpKey, shortcutSheet } from "@/lib/cmdk/help-sheet";

/** Fired by an app bar's Search button to open the menu. */
export { CMDK_EVENT } from "@/lib/cmdk/event";
import { CMDK_EVENT } from "@/lib/cmdk/event";

export interface DeckKeys {
  enabled: boolean;
  keys: Record<string, string>;
  defaults: Record<string, string>;
  labels: Record<string, string>;
}

function useDialog(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const h = () => onClose();
    d.addEventListener("close", h);
    return () => d.removeEventListener("close", h);
  }, [onClose]);
  return ref;
}

export function CommandMenu({
  role,
  mode,
  deckKeys,
  onRun,
  buttonless,
}: {
  role: Role;
  mode: AppMode;
  deckKeys?: DeckKeys;
  /** No button of its own: app bars open it with CMDK_EVENT. */
  buttonless?: boolean;
  onRun?: (run: NonNullable<Command["run"]>) => void;
}) {
  const [menu, setMenu] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState<Platform>("other");
  const menuRef = useDialog(menu, () => setMenu(false));
  const sheetRef = useDialog(sheet, () => setSheet(false));
  const all = useMemo(() => commandsFor(role, { mode }), [role, mode]);
  const shown = filterCommands(all, query);

  useEffect(() => {
    setPlatform(platformOf(typeof navigator === "undefined" ? undefined : navigator));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const p = platformOf(navigator);
      if (onCommandMenuKey(e, p, () => {
        setSheet(false);
        setQuery("");
        setMenu(true);
      })) return;
      if (isHelpKey({ key: e.key, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, target: e.target as HTMLElement | null })) {
        if (document.querySelector("dialog[open]")) return;
        e.preventDefault();
        setSheet(true);
      }
    };
    const onOpen = () => {
      setQuery("");
      setMenu(true);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener(CMDK_EVENT, onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(CMDK_EVENT, onOpen);
    };
  }, []);

  const run = (c: Command) => {
    setMenu(false);
    if (c.href) window.location.assign(c.href);
    else if (c.run === "shortcuts") setSheet(true);
    else if (c.run) onRun?.(c.run);
  };

  const deckRows = deckKeys ? shortcutSheet(deckKeys) : [];

  return (
    <>
      {buttonless ? null : (
      <button
        type="button"
        className="btn"
        data-contract="CMDK.open"
        aria-keyshortcuts={platform === "mac" ? "Meta+K" : "Control+K"}
        onClick={() => {
          setQuery("");
          setMenu(true);
        }}
      >
        Search <span className="muted">{platform === "mac" ? "⌘K" : "Ctrl+K"}</span>
      </button>
      )}
      {/* A closed dialog keeps no contents in the page (D219): its labels are not page text until it opens. */}
      <dialog ref={menuRef} className="card report-dialog" aria-labelledby="cmdk-title">
        {menu ? (
          <>
            <h2 id="cmdk-title">Find an action</h2>
            <label className="field" htmlFor="cmdk-input">
              Type what you want to do
              <input
                id="cmdk-input"
                className="report-text"
                value={query}
                autoComplete="off"
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && shown[0]) {
                    e.preventDefault();
                    run(shown[0]);
                  }
                }}
              />
            </label>
            {shown.length === 0 ? (
              <p className="muted">Nothing matches. Try another word.</p>
            ) : (
              <ul className="plain-list cmdk-list" aria-label="Actions">
                {shown.map((c) => (
                  <li key={c.id}>
                    <button type="button" className="btn cmdk-item" data-contract="CMDK.run" data-command={c.id} onClick={() => run(c)}>
                      {c.label}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="action-row">
              <button type="button" className="btn" onClick={() => setMenu(false)}>
                Close
              </button>
            </div>
          </>
        ) : null}
      </dialog>
      <dialog ref={sheetRef} className="card report-dialog" aria-labelledby="sheet-title" data-contract="HELP.sheet">
        {sheet ? (
          <>
            <h2 id="sheet-title">Keyboard shortcuts</h2>
            <table className="stack-table">
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">Key</th>
                </tr>
              </thead>
              <tbody>
                {globalShortcuts(platform).map((r) => (
                  <tr key={r.label}>
                    <td>{r.label}</td>
                    <td>
                      <kbd>{r.key}</kbd>
                    </td>
                  </tr>
                ))}
                {deckRows.map((r) => (
                  <tr key={r.action}>
                    <td>{deckKeys?.labels[r.action] ?? r.action}</td>
                    <td>
                      {r.key === null ? "Off" : <kbd>{r.key.toUpperCase()}</kbd>}
                      {r.remapped ? <span className="muted"> (changed by you)</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="note wrap">Keys never act while you are typing in a field.</p>
            <div className="action-row">
              <button type="button" className="btn" onClick={() => setSheet(false)}>
                Close
              </button>
            </div>
          </>
        ) : null}
      </dialog>
    </>
  );
}
