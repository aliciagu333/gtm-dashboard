/**
 * The one fit display (UI-59, UI_COPY "Fit"): always "Meets N of 10" in words, plus
 * "Required n of n" at pre-seed. Never a fraction, percentage, score or confidence. Unknown
 * criteria are listed under "All 10 criteria", not here; the count is kept as a data attribute.
 */
import { Info } from "@/components/ds/Info";

export const FIT_INFO =
  "How many of your 10 criteria we confirmed with a dated source. Unknown means no source either way. Set from your setup answers; edit in Rules.";

export function fitLabel(met: number): string {
  return `Meets ${met} of 10`;
}

export function requiredLabel(requiredMet: number, requiredTotal: number): string {
  return `Required ${requiredMet} of ${requiredTotal}`;
}

export function FitBadge({
  met,
  unknown,
  requiredMet,
  requiredTotal,
  infoId,
}: {
  met: number;
  unknown?: number;
  requiredMet?: number;
  requiredTotal?: number;
  /** Give an id to show the ⓘ definition (unique on the page). */
  infoId?: string;
}) {
  return (
    <span className="fit" data-met={met} data-unknown={unknown ?? 0}>
      <span className="fit-met">{fitLabel(met)}</span>
      {requiredTotal !== undefined ? (
        <>
          {" · "}
          <span className="fit-required">{requiredLabel(requiredMet ?? 0, requiredTotal)}</span>
        </>
      ) : null}
      {infoId ? (
        <>
          {" "}
          <Info id={infoId} label="What Meets N of 10 means" text={FIT_INFO} contract="CMP.info.fit" />
        </>
      ) : null}
    </span>
  );
}
