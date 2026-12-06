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
}: {
  caption: string;
  summary: string;
  data: ChartDatum[];
  asTable?: boolean;
}) {
  const [showTable, setShowTable] = useState(asTable);
  const max = Math.max(1, ...data.map((d) => d.value));

  return (
    <figure className="chart card">
      <figcaption className="chart-caption">{caption}</figcaption>
      <p className="chart-summary wrap">{summary}</p>
      <button
        type="button"
        className="disclosure"
        data-contract="CMP.chart.table"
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
                <th scope="col">Replies</th>
              </tr>
            </thead>
            <tbody>
              {data.map((d) => (
                <tr key={d.label}>
                  <th scope="row">{d.label}</th>
                  <td className="num">{d.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bars" role="img" aria-label={`${caption}. ${summary}`}>
          {data.map((d) => (
            <span key={d.label} className="bar" data-pct={Math.round((d.value / max) * 100)} aria-hidden="true" />
          ))}
        </div>
      )}
    </figure>
  );
}
