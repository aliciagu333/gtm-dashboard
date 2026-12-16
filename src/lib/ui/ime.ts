/**
 * IME-safe Enter (UI-40, BP-07): Enter submits only when no composition is active (isComposing,
 * keyCode 229) and at least 50 ms have passed since the last compositionend (Safari fires the
 * Enter keydown right after compositionend).
 */
export const COMPOSITION_GRACE_MS = 50;

export interface EnterKeyLike {
  key: string;
  isComposing: boolean;
  keyCode: number;
  timeStamp: number;
}

export function shouldSubmitOnEnter(e: EnterKeyLike, state: { lastCompositionEnd: number | null }): boolean {
  if (e.key !== "Enter") return false;
  if (e.isComposing || e.keyCode === 229) return false;
  if (state.lastCompositionEnd !== null && e.timeStamp - state.lastCompositionEnd <= COMPOSITION_GRACE_MS) return false;
  return true;
}
