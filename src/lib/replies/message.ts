/**
 * EM-65: the text of an approved reply as it will be sent: the draft, then the legal footer
 * (with the unsubscribe line), and only then the quoted thread, trimmed so the whole message stays
 * at most 60 KB. The footer always sits above any quoted text, so it is never cut or hidden in a
 * collapsed quote.
 */
export const MAX_REPLY_BYTES = 60 * 1024;

export interface ThreadMessage {
  from: string;
  at: string;
  body: string;
}

const bytes = (s: string) => new TextEncoder().encode(s).byteLength;

function cutToBytes(s: string, max: number): string {
  if (max <= 0) return "";
  if (bytes(s) <= max) return s;
  let lo = 0;
  let hi = s.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (bytes(s.slice(0, mid)) <= max) lo = mid;
    else hi = mid - 1;
  }
  return s.slice(0, lo);
}

export function buildReplyMessage(args: { draftBody: string; footer: string; thread: ThreadMessage[] }): string {
  const head = `${args.draftBody.trim()}\n\n--\n${args.footer.trim()}\n`;
  // Newest message first in the quote, as mail clients show it.
  const quoted = [...args.thread]
    .reverse()
    .map((m) => `\nOn ${m.at} ${m.from} wrote:\n${m.body.split("\n").map((l) => `> ${l}`).join("\n")}\n`)
    .join("");
  const room = MAX_REPLY_BYTES - bytes(head) - 64;
  const q = cutToBytes(quoted, room);
  return q.length < quoted.length ? `${head}${q}\n> [earlier messages trimmed]\n` : `${head}${q}`;
}
