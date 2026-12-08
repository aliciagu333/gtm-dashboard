"use client";

/**
 * Workspace switcher for shared workspaces (BP-32, F-S8-02): keyboard reachable (Enter opens, arrows
 * move, Enter picks, Escape closes) and each workspace shows your role there in words.
 */
import { useEffect, useRef, useState } from "react";

export interface TeamWorkspace {
  id: string;
  name: string;
  role: string;
}

export function TeamSwitcher({ workspaces, currentId, onSwitch }: { workspaces: TeamWorkspace[]; currentId: string; onSwitch?: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState(currentId);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const current = workspaces.find((w) => w.id === cur) ?? workspaces[0];

  useEffect(() => {
    if (open) listRef.current?.focus();
  }, [open]);

  const pick = (i: number) => {
    const w = workspaces[i];
    setCur(w.id);
    setOpen(false);
    btnRef.current?.focus();
    onSwitch?.(w.id);
  };

  return (
    <div className="switcher">
      <button
        ref={btnRef}
        type="button"
        className="switcher-trigger wrap"
        data-contract="SWITCH.ws"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls="team-ws-list"
        onClick={() => {
          setActive(Math.max(0, workspaces.findIndex((w) => w.id === cur)));
          setOpen((o) => !o);
        }}
      >
        {current.name} · {current.role}
      </button>
      {open ? (
        <ul
          id="team-ws-list"
          ref={listRef}
          role="listbox"
          tabIndex={-1}
          aria-label="Workspaces"
          aria-activedescendant={`team-ws-${active}`}
          className="switcher-list"
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(workspaces.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(active);
            } else if (e.key === "Escape") {
              setOpen(false);
              btnRef.current?.focus();
            }
          }}
        >
          {workspaces.map((w, i) => (
            <li key={w.id} id={`team-ws-${i}`} role="option" aria-selected={i === active} onClick={() => pick(i)}>
              {w.name} — {w.role}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
