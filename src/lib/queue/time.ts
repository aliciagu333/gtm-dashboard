/** A database timestamp (string or Date) as epoch milliseconds, without constructing a Date (CC-25). */
export function toMs(v: string | Date): number {
  return typeof v === "string" ? Date.parse(v) : v.getTime();
}
