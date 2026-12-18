/**
 * The review deck's account brief (SCREENS_SPEC §4, style-preview-v11 account card, D244): the
 * company line, "Meets N of 10", the decision headline, the best person, the step counts and the
 * "Why them / Why now / Why you" rows with their source chips. Read-only; built from the account
 * page read model (src/lib/accounts/page.ts) plus the sequence's own steps.
 */
import type { PgClient } from "@/lib/db/client";
import { readAccountPage } from "@/lib/accounts/page";

type Reader = Pick<PgClient, "query">;

export interface BriefRow {
  label: string;
  text: string;
  gap: string | null;
  source: { label: string; url: string } | null;
}

export interface DeckBrief {
  initials: string;
  fit: string;
  headline: string | null;
  person: { name: string; title: string | null; initials: string } | null;
  emails: number;
  linkedin: number;
  days: number;
  hypothesis: string | null;
  rows: BriefRow[];
}

/** Two letters for a name's tile: the first letter of the first two words ("Example Co." → "EC"). */
export function initialsOf(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const letters = words.slice(0, 2).map((w) => w[0]);
  if (letters.length === 1 && words[0].length > 1) letters.push(words[0][1]);
  return letters.join("").toUpperCase() || "?";
}

/** "acme.example · 5 days old" for a source chip; the host only, never the full path. */
export function sourceLabel(url: string, age: string): string {
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    // keep the raw text
  }
  return age ? `${host} · ${age}` : host;
}

export async function readDeckBrief(db: Reader, ws: string, accountId: string, sequenceId: string): Promise<DeckBrief> {
  const page = await readAccountPage(db, ws, accountId);
  const steps = await db.query<{ channel: string; day_offset: number }>(
    "select channel, day_offset from sequence_steps where sequence_id = $1 and workspace_id = $2",
    [sequenceId, ws],
  );
  const cardById = new Map(page.cards.map((c) => [c.cardId, c]));
  const best = page.people[0] ?? null;
  const emails = steps.rows.filter((s) => s.channel === "email").length;
  return {
    initials: initialsOf(page.company),
    fit: page.fit,
    headline: page.headline,
    person: best ? { name: best.name, title: best.title, initials: initialsOf(best.name) } : null,
    emails,
    linkedin: steps.rows.length - emails,
    days: steps.rows.reduce((m, s) => Math.max(m, Number(s.day_offset) || 0), 0),
    hypothesis: page.hypothesis,
    rows: page.rows.map((r) => {
      const card = r.cardIds.map((id) => cardById.get(id)).find((c) => !!c && !!c.url);
      return { label: r.label, text: r.text, gap: r.gap, source: card ? { label: sourceLabel(card.url, card.ageLabel), url: card.url } : null };
    }),
  };
}
