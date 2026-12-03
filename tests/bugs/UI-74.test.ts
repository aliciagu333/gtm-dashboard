import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { Chart } from "@/components/ds/Chart";

// UI-74: every chart has a caption, a summary sentence, a "View as table" control and a
// table with the same values.
const data = [
  { label: "Mon", value: 3 },
  { label: "Tue", value: 5 },
  { label: "Wed", value: 2 },
];

describe("UI-74 chart has a text alternative", () => {
  it("renders a caption, a summary and a View-as-table control", () => {
    const html = renderToStaticMarkup(
      createElement(Chart, { caption: "Replies per day", summary: "10 replies over 3 days.", data }),
    );
    expect(html).toContain("Replies per day");
    expect(html).toContain("10 replies over 3 days.");
    expect(html).toMatch(/data-contract="CMP.chart.table"/);
  });

  it("the table holds the same values as the chart", () => {
    const html = renderToStaticMarkup(
      createElement(Chart, { caption: "Replies per day", summary: "…", data, asTable: true }),
    );
    expect(html).toMatch(/<table/);
    for (const d of data) {
      expect(html).toContain(d.label);
      expect(html).toContain(String(d.value));
    }
  });
});
