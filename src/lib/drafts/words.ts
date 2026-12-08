/**
 * One shared counter for drafts (UI-61, F-S3-02): the on-screen counter and the rule check both
 * call these, so they can never disagree. Counts are by graphemes and words (Intl.Segmenter),
 * never bytes or UTF-16 code units, so accents, emoji families and long names count right.
 * Word counts exclude the footer (D391): callers pass greeting, sentences and sign-off only.
 */

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const wordSeg = new Intl.Segmenter(undefined, { granularity: "word" });

/** Scripts written without spaces between words: their tokens are split by the word segmenter. */
const NO_SPACE_SCRIPT = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
/** A token counts as a word when it holds a letter, a digit or a pictograph (not bare punctuation). */
const WORDISH = /[\p{L}\p{N}\p{Extended_Pictographic}]/u;

export function countGraphemes(text: string): number {
  let n = 0;
  for (const _ of graphemes.segment(text)) n++;
  return n;
}

export function countWords(text: string): number {
  let n = 0;
  for (const token of text.split(/\s+/u)) {
    if (!token || !WORDISH.test(token)) continue;
    if (NO_SPACE_SCRIPT.test(token)) {
      for (const s of wordSeg.segment(token)) if (s.isWordLike || /\p{Extended_Pictographic}/u.test(s.segment)) n++;
    } else {
      n++;
    }
  }
  return n;
}

export interface WordLimit {
  min: number;
  max: number;
}

/** First touch 50–80 words; every follow-up at most 100 (WRITING_STANDARD, F-S3-02). */
export function wordLimitFor(stepNo: number): WordLimit {
  return stepNo <= 1 ? { min: 50, max: 80 } : { min: 0, max: 100 };
}
