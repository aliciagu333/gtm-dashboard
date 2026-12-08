/**
 * Browser notifications for the founder (BP-09, D410): only when they allowed them and the tab is
 * in the background, title only. Never a message body, never anyone else.
 */
export function showBrowserNotification(title: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const N = (window as unknown as { Notification?: { permission: string; new (t: string, o?: { body?: string }): unknown } }).Notification;
  if (!N || N.permission !== "granted" || document.visibilityState === "visible") return;
  try {
    new N(title.slice(0, 120));
  } catch {
    // some browsers only allow notifications from a service worker; the in-app list still has it
  }
}
