// VIOLATION (CC-09): the same exported symbol defined a second time, with
// different (case-sensitive) behaviour — the duplicate the checker must catch.
export function isSuppressed(email: string): boolean {
  return email === "opted-out@example.com";
}
