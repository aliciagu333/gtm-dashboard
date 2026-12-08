/**
 * The booking tools whose own emails count as bookings (BP-16, D510, D512). A booking email
 * counts only when it comes from one of the tool's sender domains AND Gmail's own
 * Authentication-Results header shows a DKIM pass for one of the tool's DKIM domains (JOB-23).
 * Domains are taken from the tools' published notification formats; Alicia's real sample emails
 * (needs-alicia issue) are swapped in as extra fixtures, never as edits to these rules.
 */
export type BookingToolId = "calendly" | "cal_com";

export interface BookingTool {
  id: BookingToolId;
  label: string;
  /** The From: address domain of the tool's notification emails (a subdomain also counts). */
  senderDomains: readonly string[];
  /** The domain a DKIM signature must pass for (header.i=@… or header.d=…). */
  dkimDomains: readonly string[];
  /** Hosts of the founder's own booking links, to recognise which tool a saved link is. */
  linkHosts: readonly string[];
}

export const BOOKING_TOOLS: Readonly<Record<BookingToolId, BookingTool>> = {
  calendly: {
    id: "calendly",
    label: "Calendly",
    senderDomains: ["calendly.com"],
    dkimDomains: ["calendly.com"],
    linkHosts: ["calendly.com"],
  },
  cal_com: {
    id: "cal_com",
    label: "Cal.com",
    senderDomains: ["cal.com"],
    dkimDomains: ["cal.com"],
    linkHosts: ["cal.com", "app.cal.com"],
  },
};

export const BOOKING_TOOL_IDS: readonly BookingToolId[] = ["calendly", "cal_com"];

/** True when `host` is `domain` itself or a subdomain of it (never a look-alike suffix). */
export function hostIsOrUnder(host: string, domain: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  const d = domain.toLowerCase();
  return h === d || h.endsWith(`.${d}`);
}

export function toolForSenderDomain(domain: string): BookingToolId | null {
  for (const id of BOOKING_TOOL_IDS) if (BOOKING_TOOLS[id].senderDomains.some((d) => hostIsOrUnder(domain, d))) return id;
  return null;
}

export function toolForLinkHost(host: string): BookingToolId | "other" {
  for (const id of BOOKING_TOOL_IDS) if (BOOKING_TOOLS[id].linkHosts.some((d) => hostIsOrUnder(host, d))) return id;
  return "other";
}
