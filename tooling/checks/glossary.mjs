// CC-10: naming drift between the spec glossary and the schema. Every glossary
// term must map to an existing table, and every table must be named by a term.
import { result } from "./_util.mjs";

export function checkGlossary({ terms, tables }) {
  const tableSet = new Set(tables);
  const termTables = new Set(Object.values(terms));
  const violations = [];
  for (const [term, table] of Object.entries(terms)) {
    if (!tableSet.has(table)) {
      violations.push(`glossary term "${term}" maps to missing table "${table}"`);
    }
  }
  for (const table of tables) {
    if (!termTables.has(table)) {
      violations.push(`table "${table}" has no glossary term`);
    }
  }
  return result(violations);
}
