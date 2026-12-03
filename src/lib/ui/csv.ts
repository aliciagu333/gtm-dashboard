/**
 * CSV formula-injection escape (AI-37, LLM05). A cell that begins with = + - @ or a
 * control char (tab/CR) is prefixed with a single quote so a spreadsheet does not run it.
 */
const DANGEROUS = /^[=+\-@\t\r]/;

export function escapeCsvCell(value: string): string {
  return DANGEROUS.test(value) ? `'${value}` : value;
}
