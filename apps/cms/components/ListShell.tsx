import type { ApiResult } from "@/lib/api";

/**
 * Shared list shell: renders real API rows, or an honest empty/error state.
 * Never invents placeholder rows.
 */
export function ListShell<T extends { id: string }>({
  title,
  description,
  result,
  columns,
}: {
  title: string;
  description: string;
  result: ApiResult<T>;
  columns: { label: string; value: (row: T) => string }[];
}) {
  return (
    <section>
      <h1 style={{ fontSize: 32, margin: "8px 0" }}>{title}</h1>
      <p style={{ color: "#475569", maxWidth: 720 }}>{description}</p>

      {!result.ok ? (
        <div role="alert" style={{ background: "#FEF2F2", border: "1px solid #FECACA", borderRadius: 14, padding: 20 }}>
          <strong style={{ color: "#DC2626" }}>Could not load {title.toLowerCase()}.</strong>
          <p style={{ margin: "8px 0 0", color: "#475569" }}>{result.error}</p>
        </div>
      ) : result.data.length === 0 ? (
        <div style={{ background: "#fff", border: "1px dashed #CBD5E1", borderRadius: 14, padding: 32, textAlign: "center" }}>
          <strong>Nothing here yet.</strong>
          <p style={{ color: "#475569" }}>
            The API returned an empty list. Content appears here once it is
            created (seed/demo data, if any, will be labeled as such).
          </p>
        </div>
      ) : (
        <div style={{ overflowX: "auto", background: "#fff", border: "1px solid #E2E8F0", borderRadius: 14 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c.label} style={{ textAlign: "start", padding: "12px 16px", borderBottom: "2px solid #7C3AED" }}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.data.map((row) => (
                <tr key={row.id}>
                  {columns.map((c) => (
                    <td key={c.label} style={{ padding: "12px 16px", borderBottom: "1px solid #E2E8F0" }}>
                      {c.value(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
