/**
 * The shared CSV writer (SEC-31, UI-67, AI-37, LLM05, D171). Every export goes through here.
 *
 * A cell that begins with = + - @, tab, CR or LF (or the full-width ＝ ＋ － ＠) is prefixed
 * with a single quote so a spreadsheet shows it as text and never runs it as a formula. A cell
 * that already begins with ' is prefixed too, so unescapeCsvCell can undo the escape exactly
 * (the round trip restores every original value). Every field is quoted, inner quotes doubled,
 * and lines end with CRLF (RFC 4180).
 */
// Dangerous after any leading spaces too (DB-95): " =1+1" still runs as a formula in some apps.
const DANGEROUS = /^(?:[\t\r\n]| *[=+\-@＝＋－＠])/;
const isDangerous = (v: string) => DANGEROUS.test(v);

/** Neutralizes a formula-leading cell by prefixing '. Safe values are returned unchanged. */
export function escapeCsvCell(value: string): string {
  return isDangerous(value) || value.startsWith("'") ? `'${value}` : value;
}

/** Reverses escapeCsvCell: drops the one ' that escapeCsvCell added, and nothing else. */
export function unescapeCsvCell(cell: string): string {
  return cell.startsWith("'") && (isDangerous(cell.slice(1)) || cell[1] === "'") ? cell.slice(1) : cell;
}

/** One escaped, quoted CSV field (inner quotes doubled). */
export function csvField(value: string): string {
  return `"${escapeCsvCell(value).replace(/"/g, '""')}"`;
}

/** A whole CSV table: every field quoted, every line (the last included) ended with CRLF. */
export function writeCsv(rows: readonly (readonly string[])[]): string {
  return rows.map((row) => `${row.map(csvField).join(",")}\r\n`).join("");
}
