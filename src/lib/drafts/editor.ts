/**
 * Draft editor state (UI-17, BP-07): the textarea is controlled by what the founder typed, never
 * by the last saved value, so a refused or over-limit save keeps the text and shows the reason.
 * Word limits (first touch 50–80, follow-ups ≤100) only block `ready`, never the save.
 */
export const FIRST_TOUCH_MAX_WORDS = 80;
export const FOLLOW_UP_MAX_WORDS = 100;

export type SavedResult = { ok: true } | { ok: false; message: string };

export interface DraftEditorInput {
  stepNo: number;
  text: string;
  saved?: SavedResult | null;
}

export interface DraftEditorState {
  value: string;
  error: string | null;
  maxWords: number;
}

export function draftEditorState(input: DraftEditorInput): DraftEditorState {
  return {
    value: input.text,
    error: input.saved && !input.saved.ok ? input.saved.message : null,
    maxWords: input.stepNo <= 1 ? FIRST_TOUCH_MAX_WORDS : FOLLOW_UP_MAX_WORDS,
  };
}
