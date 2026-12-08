/** "12 of 20 reviewed" (F-S3-07). */
export function progressLine(done: number, total: number): string {
  return `${Math.max(0, done)} of ${Math.max(0, total)} reviewed`;
}
