/**
 * "Where your data lives" (BP-31, F-S8-11, D641): the one list, generated from the registry in
 * src/lib/data-location/stores.ts, shown on /data and from Settings (DATA.where).
 */
import { STORES, dataLocationStatement, kindText, ANTHROPIC_DATA_TERMS } from "@/lib/data-location/stores";

export function DataLocationList() {
  const statement = dataLocationStatement().replace(` (Anthropic's data terms: ${ANTHROPIC_DATA_TERMS})`, "");
  return (
    <section aria-label="Where your data lives" className="stack">
      <p className="wrap">{statement}</p>
      <ul>
        {STORES.map((s) => (
          <li key={s.id} className="wrap">
            <strong>{s.label}</strong> &middot; {kindText(s.kind)}. {s.holds}
          </li>
        ))}
      </ul>
      <p className="wrap">
        <a href={ANTHROPIC_DATA_TERMS} rel="noreferrer" target="_blank">
          Anthropic&rsquo;s data terms
        </a>
      </p>
    </section>
  );
}
