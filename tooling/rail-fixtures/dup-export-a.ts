// VIOLATION (CC-09): a registry symbol defined in two places (first definition).
export function isSuppressed(email: string): boolean {
  return email.endsWith("@opted-out.example");
}
