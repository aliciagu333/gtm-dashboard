/** Team settings section names (BP-32). Kept in its own module so the app shell can read them without bundling the team library. */
export type TeamSection = "people" | "workspace" | "away" | "sharing" | "audit";
export const TEAM_SECTIONS: readonly TeamSection[] = ["people", "workspace", "away", "sharing", "audit"];
