/**
 * Update-ready banner (ARCHITECTURE_V2_INTEGRITY §8, UI-95). After BP-01b's backup, an update
 * waiting to apply shows "Update ready — back up & reload". It never reloads by itself and
 * never applies while the founder is editing — it waits for their click.
 */
import { UPDATE_READY_MESSAGE } from "@/lib/app/version";

export function UpdateReadyBanner({ onReload }: { onReload?: () => void }) {
  return (
    <div className="banner" role="region" aria-label="Update ready">
      <span className="banner-message wrap">{UPDATE_READY_MESSAGE}</span>
      <button type="button" className="btn" onClick={onReload}>
        Back up &amp; reload
      </button>
    </div>
  );
}
