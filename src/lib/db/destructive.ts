/**
 * DB-72 (expand/contract): a destructive migration (DROP or RENAME) is only allowed in a
 * migration whose name ends in `_contract`, so dropping or renaming is a deliberate,
 * clearly-marked step and never breaks a running app by surprise.
 */
import { Migration } from "./migrations";

const DESTRUCTIVE =
  /\b(drop\s+(table|column|type|view|index|schema|sequence|constraint|function|trigger|materialized)|rename)\b/i;

export interface DestructiveFinding {
  version: number;
  name: string;
  statement: string;
}

export function findDestructiveMigrations(migrations: Migration[]): DestructiveFinding[] {
  const out: DestructiveFinding[] = [];
  for (const m of migrations) {
    if (m.name.endsWith("_contract")) continue;
    const match = m.sql.match(DESTRUCTIVE);
    if (match) out.push({ version: m.version, name: m.name, statement: match[0] });
  }
  return out;
}
