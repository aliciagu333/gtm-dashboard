/**
 * Glance cell (SCREENS_SPEC §1): a label, one big number, a status line with an icon, one
 * optional action, and an optional ⓘ. An empty cell shows "All clear" with no action.
 */
import { StatusWord } from "./StatusWord";
import { Info } from "./Info";
import { Button } from "./Button";
import type { StatusWord as Word } from "@/lib/ui/status-words";

export function GlanceCell({
  id,
  label,
  value,
  status,
  action,
  info,
}: {
  id: string;
  label: string;
  value: string | number;
  status?: Word;
  action?: { contract: string; label: string; onClick?: () => void };
  info?: { label: string; text: string };
}) {
  return (
    <div className="glance card">
      <div className="glance-head">
        <span className="label">{label}</span>
        {info ? <Info id={`${id}-info`} label={info.label} text={info.text} /> : null}
      </div>
      <p className="glance-num num">{value}</p>
      {status ? <StatusWord word={status} /> : null}
      {action ? (
        <Button contract={action.contract} onClick={action.onClick}>
          {action.label}
        </Button>
      ) : null}
    </div>
  );
}
