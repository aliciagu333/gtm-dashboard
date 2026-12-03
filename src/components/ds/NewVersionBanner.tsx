/**
 * New-version banner (UI-02/UI-03, interaction_contract SHELL.newversion.reload). After a
 * deploy, an open tab gets a plain "A new version is ready. Reload" message with a live
 * Reload control — never a dead button, never an automatic reload.
 */
import { NEW_VERSION_MESSAGE } from "@/lib/app/version";

export function NewVersionBanner({ onReload }: { onReload?: () => void }) {
  return (
    <div className="banner" role="region" aria-label="New version">
      <span className="banner-message wrap">{NEW_VERSION_MESSAGE}</span>
      <button type="button" className="btn" data-contract="SHELL.newversion.reload" onClick={onReload}>
        Reload
      </button>
    </div>
  );
}
