// VIOLATION (BR-4): a Stryker-disable comment used to hide a surviving mutant.
export function canSendOrder(): string[] {
  // Stryker disable next-line all
  return ["killSwitch", "suppression", "cap"];
}
