"use client";
/**
 * North-star tile (F-S7-09, UI-74): label and the value with its count, and "View as table"
 * (NORTH.table) listing the same values. Never a rate without its count.
 */
import { useState } from "react";
import type { NorthStar } from "@/lib/learning/north-star";

export function NorthStarTile({ north }: { north: NorthStar }) {
  const [table, setTable] = useState(false);
  return (
    <div className="north-star">
      <p className="wrap">
        <span className="empty-status">{north.label}</span>: {north.text}
      </p>
      <button
        type="button"
        className="disclosure"
        data-contract="NORTH.table"
        aria-expanded={table}
        aria-controls="north-star-table"
        onClick={() => setTable((t) => !t)}
      >
        {table ? "Hide table" : "View as table"}
      </button>
      <div id="north-star-table" className="table-scroll" hidden={!table}>
        {table ? (
          <table className="stack-table">
            <caption className="sr-only">{north.label}</caption>
            <thead>
              <tr>
                <th scope="col">Measure</th>
                <th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              {north.rows.map((r) => (
                <tr key={r.measure}>
                  <th scope="row">{r.measure}</th>
                  <td className="num">{r.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </div>
    </div>
  );
}
