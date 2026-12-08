/**
 * The consent script's dated reference (F-S6-11, D604; MEETING_KIT_SPEC "Every stage", research
 * AG-11 C17–C20). A dated reference with its source and "check current law": never legal advice.
 * Update the date and the lists together when the source is re-checked.
 */
export interface ConsentReference {
  source: { name: string; url: string };
  euSource: { name: string; url: string };
  asOf: string;
  allParty: readonly string[];
  mixed: readonly string[];
  caveats: readonly string[];
  eu: string;
  note: string;
}

export const CONSENT_REFERENCE: ConsentReference = {
  source: {
    name: "Reporters Committee for Freedom of the Press, Reporter's Recording Guide",
    url: "https://www.rcfp.org/introduction-to-reporters-recording-guide/",
  },
  euSource: {
    name: "AEPD (Spanish data protection authority), AI voice transcription guidance",
    url: "https://www.aepd.es/en/press-and-communication/blog/ai-voice-transcription-ii-accountability-rights-and-transparency",
  },
  asOf: "2026-11-30",
  allParty: ["CA", "DE", "FL", "IL", "MD", "MA", "MI", "MT", "NH", "PA", "WA"],
  mixed: ["CT", "NV", "OR", "MO"],
  caveats: ["HI", "ME"],
  eu: "Attendees in the EU: say before and during the call that it is recorded or transcribed, ask each time, and say how long you keep it. Joining after a warning is not consent.",
  note: "This is a dated reference list, not legal advice. Laws change: check current law before you record.",
};

/** The script the founder reads at the start of a call (a draft they can edit; never sent). */
export function consentScriptBody(): string {
  const r = CONSENT_REFERENCE;
  return [
    "Before we start: is it OK with everyone if I record and transcribe this call, so I can focus on you and not on notes? I'll keep the recording only as long as I need it. If anyone would rather not, I won't record.",
    "",
    `Ask everyone on the call, every time. Treat every call as needing everyone's consent: ${r.allParty.join(", ")} require all parties' consent; ${r.mixed.join(", ")} have mixed rules; ${r.caveats.join(" and ")} have caveats.`,
    r.eu,
    "",
    `Reference as of ${r.asOf}. ${r.note}`,
  ].join("\n");
}
