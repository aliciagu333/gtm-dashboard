/**
 * The page's Trusted Types policy (SEC-11). The CSP sets `require-trusted-types-for 'script'`,
 * which blocks every assignment to a script sink unless a policy vouches for the value. The
 * app's own code never builds script URLs, but Next's chunk loader sets `script.src`, so
 * without a policy the site loads nothing at all (D190: it only showed on the deployed site,
 * because the local e2e server sent no headers).
 *
 * The `default` policy therefore vouches for two things: an http(s) script URL on this site's own
 * origin (not blob:, data: or javascript:), and the one exact Google sign-in script URL
 * https://accounts.google.com/gsi/client (D257: without it "Continue with Google" did nothing).
 * Anything else — a URL on another origin, raw HTML, a string compiled as code — still throws,
 * so the DOM-XSS sinks the rule exists for stay closed.
 */
export const TRUSTED_TYPES_POLICY = `(function(){
  try {
    var tt = window.trustedTypes;
    if (!tt || !tt.createPolicy || tt.defaultPolicy) return;
    tt.createPolicy('default', {
      createScriptURL: function (url) {
        var u = new URL(url, document.baseURI);
        // Google sign-in: this exact URL only (no query, no other path on that host; D257).
        if (u.href === 'https://accounts.google.com/gsi/client') return url;
        // blob: URLs report the page's own origin, so the scheme is checked too (D194).
        if ((u.protocol !== 'https:' && u.protocol !== 'http:') || u.origin !== window.location.origin) {
          throw new TypeError('blocked script URL: ' + u.protocol + '//' + u.host);
        }
        // Return the value unchanged: Next's chunk loader keys its pending promises on the
        // exact string it assigned, so rewriting it to an absolute URL leaves the promise
        // unresolved and the app waits for ever (D192).
        return url;
      },
    });
  } catch (e) {
    /* An older browser without Trusted Types needs no policy. */
  }
})();`;
