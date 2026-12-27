/**
 * This browser's own name on its Drive backups (D273), such as "Chrome on Mac 4F2A", shown when two
 * devices hold different work. Kept outside the database, because a restored database would bring
 * another device's name with it.
 */
const KEY = "gtm.device";

export function describeBrowser(ua: string): string {
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "this device";
  return `${browser} on ${os}`;
}

export function backupDeviceName(): string {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return saved;
    const tag = crypto.randomUUID().slice(0, 4).toUpperCase();
    const name = `${describeBrowser(navigator.userAgent)} ${tag}`;
    localStorage.setItem(KEY, name);
    return name;
  } catch {
    return describeBrowser(navigator.userAgent); // storage is blocked
  }
}
