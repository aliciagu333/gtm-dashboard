/**
 * The code keyword net every reply passes before any AI triage (GC-D1, GC-D2, GC-C4, EM-45):
 * opt-out words, "not interested" (handled exactly like an opt-out) and "wrong person". By code,
 * never by a model, so an injected instruction in the reply cannot talk its way past it.
 * BP-11's optout.ts re-exports this as `optOutNet` (D472).
 */

const OPT_OUT = [
  /\bunsubscribe\b/i,
  /^\s*stop\s*[.!]*\s*$/im,
  /\bstop (e-?mailing|contacting|writing|messaging|sending)\b/i,
  /\bremove me\b/i,
  /\btake me off\b/i,
  /\b(do not|don['’]t|dont) (contact|email|e-mail|message|write to) me\b/i,
  /\bopt(ed)?[- ]?out\b/i,
  /\bno (more|further) (emails|messages)\b/i,
];
const NOT_INTERESTED = [/\bnot interested\b/i, /\bno interest\b/i, /\bnot (a )?fit for us\b/i, /\bwe['’]?re all set\b/i];
const WRONG_PERSON = [/\b(not|wrong) (the )?right person\b/i, /\bwrong person\b/i, /\bno longer (work|with)\b/i, /\bi['’]?m not the (person|one)\b/i, /\bnot my (area|department|role)\b/i];

export interface NetResult {
  optOut: boolean;
  notInterested: boolean;
  wrongPerson: boolean;
}

/** Only the reply's own words: quoted history (lines starting with ">") is ignored. */
export function ownWords(text: string): string {
  const lines = (text ?? "").slice(0, 20_000).split(/\r?\n/);
  const cut = lines.findIndex((l) => /^On .+wrote:\s*$/.test(l.trim()));
  return (cut >= 0 ? lines.slice(0, cut) : lines).filter((l) => !/^\s*>/.test(l)).join("\n");
}

export function optOutNet(text: string): NetResult {
  const t = ownWords(text);
  return {
    optOut: OPT_OUT.some((r) => r.test(t)),
    notInterested: NOT_INTERESTED.some((r) => r.test(t)),
    wrongPerson: WRONG_PERSON.some((r) => r.test(t)),
  };
}
