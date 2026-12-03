/**
 * UI-28: a prefetch or a GET must never cause a side effect. In this static app a
 * destructive/auth action (sign out, disconnect, revoke, delete, back up, restore) must be a
 * <button> that runs code on click, never an <a>/<Link href> that a link prefetch or a mail
 * scanner could follow. This scanner flags any such href so the rule is enforced in tests.
 */
const SIDE_EFFECT = /(sign-?out|signout|logout|disconnect|revoke|delete|back-?up|backup|restore)/i;

// <a ...> or <Link ...> with an href="…", href='…', or href={`…`}
const LINK_HREF = /<(?:a|Link)\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|\{`([^`]*)`\})/gi;

export function findSideEffectLinks(source: string): string[] {
  const hits: string[] = [];
  for (const m of source.matchAll(LINK_HREF)) {
    const href = m[1] ?? m[2] ?? m[3] ?? "";
    if (SIDE_EFFECT.test(href)) hits.push(href);
  }
  return hits;
}
