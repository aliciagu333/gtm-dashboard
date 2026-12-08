/**
 * Google Picker origins (BP-33, UI-20 re-scoped by D662). There are no server actions to protect
 * with an origin check: sharing runs from the site's own address (a *.pages.dev or the founder's
 * domain), and the Picker's messages are accepted only from Google's own origin.
 */
export const PICKER_MESSAGE_ORIGINS = Object.freeze(["https://docs.google.com"]);

export function pickerOrigins(siteUrl: string): { appOrigin: string; acceptMessagesFrom: string[] } {
  const u = new URL(siteUrl);
  if (u.protocol !== "https:" && u.hostname !== "localhost" && u.hostname !== "127.0.0.1") throw new Error("The site must be served over https.");
  return { appOrigin: u.origin, acceptMessagesFrom: [...PICKER_MESSAGE_ORIGINS] };
}

/** True only for a message that came from Google's Picker. */
export function isPickerMessage(origin: string): boolean {
  return PICKER_MESSAGE_ORIGINS.includes(origin);
}
