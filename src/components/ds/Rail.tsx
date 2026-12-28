/**
 * Left navigation rail (F-S1-11, SCREENS_SPEC §7). Shows the workspace name, a role badge in
 * words, the destinations the permissions map allows the role (Viewer: no Settings), and the
 * account actions (Activity, Sign out). The current destination is marked with aria-current.
 * Under 860 px the rail is hidden and TabBar takes over (globals.css).
 */
import { railItemsFor, type Role, type RailItem } from "@/lib/ui/permissions";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { Brand } from "./Brand";
import dynamic from "next/dynamic";
import type { TeamWorkspace } from "../team/TeamSwitcher";

// Shown only with more than one shared workspace, so it stays out of the first load (UI-92).
const TeamSwitcher = dynamic(() => import("../team/TeamSwitcher").then((m) => m.TeamSwitcher), { ssr: false });

const RAIL_CONTRACT: Record<RailItem, string> = {
  today: "SHELL.rail.today",
  accounts: "SHELL.rail.accounts",
  meetings: "SHELL.rail.meetings",
  settings: "SHELL.rail.settings",
};
const RAIL_HREF: Record<RailItem, string> = {
  today: "/",
  accounts: "/accounts",
  meetings: "/meetings",
  settings: "/settings",
};
const RAIL_TEXT: Record<RailItem, string> = {
  today: "Today",
  accounts: "Accounts",
  meetings: "Meetings",
  settings: "Settings",
};

export function Rail({
  role,
  current,
  workspace,
  roleBadge,
  workspaces = [],
  onActivity,
  onSignOut,
  teamWorkspaces,
}: {
  role: Role;
  current: RailItem;
  workspace: string;
  roleBadge: string;
  workspaces?: string[];
  onActivity?: () => void;
  onSignOut?: () => void;
  /** BP-32: shared workspaces with your role in each (F-S8-02). */
  teamWorkspaces?: TeamWorkspace[];
}) {
  const items = railItemsFor(role);
  // The rail itself is the navigation landmark, so every rail element (workspace, links,
  // account actions) sits inside a landmark — nothing floats outside one (axe region rule).
  return (
    <nav className="rail" aria-label="Main">
      <Brand />
      <div className="rail-ws">
        {teamWorkspaces && teamWorkspaces.length > 1 ? (
          <TeamSwitcher workspaces={teamWorkspaces} currentId={teamWorkspaces[0].id} />
        ) : workspaces.length > 1 ? (
          <WorkspaceSwitcher current={workspace} workspaces={workspaces} />
        ) : (
          <span className="rail-ws-name wrap">{workspace}</span>
        )}
        <span className="label rail-role">{roleBadge}</span>
      </div>

      <ul className="rail-list">
        {items.map((it) => (
          <li key={it}>
            <a
              href={RAIL_HREF[it]}
              className="rail-link"
              data-contract={RAIL_CONTRACT[it]}
              aria-current={current === it ? "page" : undefined}
            >
              {RAIL_TEXT[it]}
            </a>
          </li>
        ))}
      </ul>

      <div className="rail-account">
        <button type="button" className="rail-account-btn" data-contract="CMP.activity.open" onClick={onActivity}>
          Activity
        </button>
        <button type="button" className="rail-account-btn" data-contract="SHELL.signout" onClick={onSignOut}>
          Sign out
        </button>
      </div>
    </nav>
  );
}
