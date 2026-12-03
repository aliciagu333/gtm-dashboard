/**
 * A table that stacks into labelled rows under the breakpoint (UI-73). Its own horizontal
 * scroll container means a wide table never makes the whole page scroll sideways.
 */
export interface Column {
  key: string;
  header: string;
}

export function StackTable({
  caption,
  columns,
  rows,
}: {
  caption: string;
  columns: Column[];
  rows: Record<string, string | number>[];
}) {
  return (
    <div className="table-scroll">
      <table className="stack-table" aria-label={caption}>
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} scope="col">
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {columns.map((c, j) =>
                j === 0 ? (
                  <th key={c.key} scope="row" className="wrap">
                    {r[c.key]}
                  </th>
                ) : (
                  <td key={c.key} className="num">
                    {r[c.key]}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
