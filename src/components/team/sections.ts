/** Team settings section names (BP-32). Kept in its own module so the app shell can read them without bundling the team library. */
export type TeamSection = "people" | "workspace" | "away" | "sharing" | "audit" | "signoff" | "client-view";
/** BP-33 adds the agency sections: client sign-off and what the client sees. */
export const TEAM_SECTIONS: readonly TeamSection[] = ["people", "workspace", "away", "sharing", "audit", "signoff", "client-view"];
