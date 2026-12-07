// Contracts wave CT-W (D203): where each home prompt registers its real module, one line per
// provider inside registerRealProviders(), e.g. `provide("approvals-read", createApprovalsReader());`
// (BP-09, importing `provide` from "./providers"). The app shell calls registerRealProviders()
// once at start (src/components/GtmApp.tsx). Empty until the first home prompt merges;
// lines appended by two branches merge trivially. tests/unit/contracts/providers.test.ts checks
// that every provider whose home prompt is logged passing is registered here.

let registeredOnce = false;

export function registerRealProviders(): void {
  if (registeredOnce) return;
  registeredOnce = true;
  // Home prompts add their provide(...) lines here.
}
