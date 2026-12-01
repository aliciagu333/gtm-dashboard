// BR-4: an e2e test fails if the production build logs a console error, a
// hydration warning, a page error, or a failed first-party request.
import { result } from "./_util.mjs";

/**
 * events: { type: "console"|"pageerror"|"requestfailed", level?, text? }[]
 * Returns the list of offending events (empty = the page was clean).
 */
export function evaluateConsole(events) {
  const violations = [];
  for (const e of events) {
    if (e.type === "pageerror") violations.push(`page error: ${e.text ?? ""}`);
    else if (e.type === "requestfailed") violations.push(`failed request: ${e.text ?? ""}`);
    else if (e.type === "console") {
      if (e.level === "error") violations.push(`console.error: ${e.text ?? ""}`);
      else if (e.level === "warning" && /hydrat|Warning:/i.test(e.text ?? "")) {
        violations.push(`hydration warning: ${e.text ?? ""}`);
      }
    }
  }
  return violations;
}

export function evaluatePage(events) {
  return result(evaluateConsole(events));
}
