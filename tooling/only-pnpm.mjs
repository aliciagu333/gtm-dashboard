// Preinstall guard (CC-18): refuse any package manager other than pnpm, so a
// stray `npm install` / `yarn` can never create a second lockfile. Skipped under
// `--ignore-scripts` (CI), where pnpm is used explicitly anyway.
const ua = process.env.npm_config_user_agent || "";
if (!ua.startsWith("pnpm")) {
  console.error(
    "\nThis project uses pnpm. Run `pnpm install` (see CLAUDE.md > Commands).\n" +
      `Detected package manager: ${ua || "unknown"}\n`,
  );
  process.exit(1);
}
