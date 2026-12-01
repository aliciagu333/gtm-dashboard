// VIOLATION (CC-21): an exported symbol that nothing imports — dead code that can
// mask the real path (two sendEmail functions, the tested one unused).
export function sendEmailUnusedDuplicate(): void {
  // never imported anywhere
}
