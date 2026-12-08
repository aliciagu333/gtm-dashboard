// Planted violation (BP-29, D622): an environment flag that would turn a guardrail off. The
// guardrail-flag scanner must report it; nothing imports this file.
export function suppressionEnabled(): boolean {
  if (process.env.DISABLE_SUPPRESSION === "1") return false;
  return true;
}
