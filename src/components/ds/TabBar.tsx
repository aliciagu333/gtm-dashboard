/**
 * Bottom tab bar (F-S1-11, F-X-11). Under 860 px it replaces the rail with the same
 * destinations. Shown only under the breakpoint (globals.css); the current tab is marked.
 */
import { railItemsFor, type Role, type RailItem } from "@/lib/ui/permissions";

const TAB_CONTRACT: Record<RailItem, string> = {
  today: "SHELL.tabbar.today",
  accounts: "SHELL.tabbar.accounts",
  meetings: "SHELL.tabbar.meetings",
  settings: "SHELL.tabbar.settings",
};
const TAB_HREF: Record<RailItem, string> = {
  today: "/",
  accounts: "/accounts",
  meetings: "/meetings",
  settings: "/settings",
};
const TAB_TEXT: Record<RailItem, string> = {
  today: "Today",
  accounts: "Accounts",
  meetings: "Meetings",
  settings: "Settings",
};

export function TabBar({ role, current }: { role: Role; current: RailItem }) {
  const items = railItemsFor(role);
  return (
    <nav className="tabbar" aria-label="Bottom">
      <ul>
        {items.map((it) => (
          <li key={it}>
            <a
              href={TAB_HREF[it]}
              className="tabbar-link"
              data-contract={TAB_CONTRACT[it]}
              aria-current={current === it ? "page" : undefined}
            >
              {TAB_TEXT[it]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
