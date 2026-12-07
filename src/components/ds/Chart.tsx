"use client";

/**
 * Chart frame with a text alternative (F-X-02, UI-74). Every chart has a caption, a summary
 * sentence and a "View as table" control; the table holds the same values as the bars. The
 * bars are a labelled image; the table is the accessible source of truth.
 */
import { useState } from "react";

export interface ChartDatum {
  label: string;
  value: number;
}

export function Chart({
  caption,
  summary,
  data,
  asTable = false,
  contract = "CMP.chart.table",
  valueHeader = "Replies",
  formatValue = (v: number) => String(v),
  extraColumn,
}: {
  caption: string;
  summary: string;
  data: ChartDatum[];
  asTable?: boolean;
  /** The table toggle's contract id (a screen's own chart has its own, e.g. SETTINGS.cost.table). */
  contract?: string;
  valueHeader?: string;
  formatValue?: (v: number) => string;
  /** One more column in the table view, e.g. "Per meeting" (a dash until meetings exist). */
  extraColumn?: { header: string; cell: (d: ChartDatum) => string };
}) {
  const [showTable, setShowTable] = useState(asTable);
  // Scale to the largest value (works for dollars under $1 too); all-zero data stays flat.
  const peak = Math.max(0, ...data.map((d) => d.value));
  const max = peak > 0 ? peak : 1;

  const pct = (v: number) => Math.round((Math.max(0, v) / max) * 100);

  return (
    <figure className="chart card">
      <figcaption className="chart-caption">{caption}</figcaption>
      <p className="chart-summary wrap">{summary}</p>
      <button
        type="button"
        className="disclosure"
        data-contract={contract}
        aria-pressed={showTable}
        onClick={() => setShowTable((s) => !s)}
      >
        {showTable ? "View as chart" : "View as table"}
      </button>
      {showTable ? (
        <div className="table-scroll">
          <table className="stack-table" aria-label={caption}>
            <caption className="sr-only">{caption}</caption>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">{valueHeader}</th>
                {extraColumn ? <th scope="col">{extraColumn.header}</th> : null}
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.label}>
                  <th scope="row">{d.label}</th>
                  <td className="num">{formatValue(d.value)}</td>
                  {extraColumn ? <td className="num">{extraColumn.cell(d)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bars" role="img" aria-label={`${caption}. ${summary}`}>
          {data.map((d) => (
            <span key={d.label} className="bar" data-pct={pct(d.value)} style={{ height: `${pct(d.value)}%` }} aria-hidden="true" />
          ))}
        </div>
      )}
    </figure>
  );
}
