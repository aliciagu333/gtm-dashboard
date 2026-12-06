"use client";

/**
 * Workspace switcher (interaction_contract SHELL.switcher; switching data is BP-32). With one
 * workspace it shows the name only — no control. With more than one it opens a list of names.
 */
import { useState } from "react";

export function WorkspaceSwitcher({
  current,
  workspaces,
}: {
  current: string;
  workspaces: string[];
}) {
  const [open, setOpen] = useState(false);

  if (workspaces.length <= 1) {
    return <span className="ws-single wrap">{current}</span>;
  }

  return (
    <div className="switcher">
      <button
        type="button"
        className="switcher-trigger"
        data-contract="SHELL.switcher"
        aria-expanded={open}
        aria-controls="ws-list"
        onClick={() => setOpen((o) => !o)}
      >
        {current}
      </button>
      <ul id="ws-list" className="switcher-list" hidden={!open}>
        {workspaces.map((w) => (
          <li key={w} aria-current={w === current ? "true" : undefined}>
            {w}
          </li>
        ))}
      </ul>
    </div>
  );
}
