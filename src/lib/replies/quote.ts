/**
 * EM-37: classification reads only the reply's NEW text. Everything from the first quote header
 * on is our own earlier email (with its "Reply STOP to opt out" footer), so it is cut before the
 * keyword net or the model sees anything. Handles Gmail "On … wrote:" and its de/fr/es/it/nl/pt
 * forms, Outlook "-----Original Message-----" and "From: … Sent: …" blocks, and "> " quoted lines.
 * A forwarded message at the very top ("---------- Forwarded message") is new content, kept.
 */

const ATTRIBUTION: readonly RegExp[] = [
  /^On .{4,200}\bwrote:\s*$/,
  /^Am .{4,200}\bschrieb\b.{0,200}:\s*$/,
  /^Le .{4,200}\ba écrit\s*:\s*$/,
  /^El .{4,200}\bescribió\s*:\s*$/,
  /^Il giorno .{4,200}\bha scritto\s*:\s*$/,
  /^Op .{4,200}\bschreef\b.{0,200}:\s*$/,
  /^Em .{4,200}\bescreveu\s*:\s*$/,
  /^-{2,}\s*(Original Message|Ursprüngliche Nachricht|Message d'origine|Mensaje original|Messaggio originale)\s*-{2,}\s*$/i,
  /^_{8,}\s*$/,
];

/** An Outlook header block: "From:" then "Sent:"/"Date:" within the next two lines. */
function outlookBlockAt(lines: string[], i: number): boolean {
  if (!/^(From|Von|De|Da|Van):\s/.test(lines[i])) return false;
  return lines.slice(i + 1, i + 3).some((l) => /^(Sent|Date|Gesendet|Envoyé|Enviado|Inviato|Verzonden):\s/.test(l));
}

/** The new text of a reply: everything above the first quote header or quoted line. */
export function stripQuoted(body: string): string {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  let cut = lines.length;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (ATTRIBUTION.some((re) => re.test(line)) || outlookBlockAt(lines, i) || /^>/.test(line)) {
      cut = i;
      break;
    }
  }
  return lines.slice(0, cut).join("\n").replace(/\s+$/, "");
}
