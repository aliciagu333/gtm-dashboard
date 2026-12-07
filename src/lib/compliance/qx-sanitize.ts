/**
 * Control-character stripping for all untrusted text (AI-34, AGENTS §1, D160). Unicode tag
 * characters (U+E0000–E007F) can spell out an invisible instruction; zero-width characters
 * (U+200B–200F, U+FEFF) split words so phrase checks miss them; bidi embedding, override and
 * isolate controls (U+202A–202E, U+2066–2069) reorder what a person sees. All of them are removed
 * before any model sees the text. The loop runs until nothing changes, so a removal that joins two
 * halves of something into a new banned character cannot leave one behind (UTF-16 surrogates).
 */

/** True for a code point that must never reach a model. */
export function isControlCodePoint(cp: number): boolean {
  return (
    (cp >= 0xe0000 && cp <= 0xe007f) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2066 && cp <= 0x2069) ||
    cp === 0xfeff
  );
}

/** The text without banned characters, and how many were removed. */
export function stripControls(text: string): { text: string; removed: number } {
  let current = text;
  let removed = 0;
  for (;;) {
    let out = "";
    let n = 0;
    for (const ch of current) {
      if (isControlCodePoint(ch.codePointAt(0) as number)) n++;
      else out += ch;
    }
    if (n === 0) return { text: current, removed };
    removed += n;
    current = out;
  }
}
