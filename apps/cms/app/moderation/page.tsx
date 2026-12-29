"use client";

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/components/AuthGate";
import { Alert, ReadOnlyBanner, buttonStyle, colors, inputStyle } from "@/components/ui";
import { apiRequest, fetchList, type ApiResult } from "@/lib/api";

/**
 * Moderation queue (Phase 4). Endpoints (REST /api/v1, admin/editor):
 *   GET  /community/moderation/reports?status=open
 *   POST /community/moderation/reports/:id/action {action, note}
 *   
 * Role gating here is UX only — the API enforces RBAC (403). Non
 * admin/editor roles see a read-only explanation and no action controls.
 * 404/503/network render honest error states; no fake reports.
 */
interface ReportRow {
  id: string;
  targetType?: string;
  targetId?: string;
  reason?: string;
  status?: string;
  reporterName?: string;
  reporterEmail?: string;
  targetLabel?: string;
  createdAt?: string;
  [key: string]: unknown;
}

function normalizeReports(rows: ReportRow[]): ReportRow[] {
  return rows.map((r) => {
    const reporter = (r.reporter ?? {}) as Record<string, unknown>;
    const target = (r.target ?? {}) as Record<string, unknown>;
    return {
      ...r,
      targetType: r.targetType ?? (typeof target.type === "string" ? target.type : undefined),
      targetId: r.targetId ?? (typeof target.id === "string" ? target.id : undefined),
      targetLabel:
        r.targetLabel ??
        (typeof target.label === "string" ? target.label
        : typeof target.title === "string" ? target.title
        : typeof target.displayName === "string" ? target.displayName
        : undefined),
      reporterName:
        r.reporterName ?? (typeof reporter.displayName === "string" ? reporter.displayName : undefined),
      reporterEmail:
        r.reporterEmail ?? (typeof reporter.email === "string" ? reporter.email : undefined),
    };
  });
}

const STATUS_FILTERS = ["open", "resolved", "dismissed", "all"] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

export default function ModerationPage() {
  const { user } = useAuth();
  const role = (user?.role ?? "").toLowerCase();
  const isModerator = role === "admin" || role === "editor";

  const [filter, setFilter] = useState<StatusFilter>("open");
  const [result, setResult] = useState<ApiResult<ReportRow> | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});

  const load = useCallback(async (status: StatusFilter) => {
    setResult(null);
    const path = status === "all"
      ? "/community/moderation/reports"
      : `/community/moderation/reports?status=${status}`;
    const res = await fetchList<ReportRow>(path);
    setResult(res.ok ? { ok: true, data: normalizeReports(res.data) } : res);
  }, []);

  useEffect(() => {
    if (isModerator) void load(filter);
  }, [isModerator, filter, load]);

  const act = async (report: ReportRow, action: "resolve" | "dismiss") => {
    setBusyId(report.id);
    setNotice(null);
    try {
      await apiRequest(`/community/moderation/reports/${encodeURIComponent(report.id)}/action`, {
        method: "POST",
        body: {
          action: action === "dismiss" ? "dismiss" : "warn",
          note: notes[report.id]?.trim() ?? "",
        },
      });
      setNotice({
        kind: "ok",
        text: `Report ${report.id} ${action === "resolve" ? "resolved" : "dismissed"}.`,
      });
      await load(filter);
    } catch (err) {
      setNotice({
        kind: "error",
        text: err instanceof Error
          ? `Could not ${action} report: ${err.message}`
          : `Could not ${action} report.`,
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section>
      <h1 style={{ fontSize: 32, margin: "8px 0" }}>Moderation queue</h1>
      <p style={{ color: colors.muted, maxWidth: 720 }}>
        Community reports (users, messages, groups, shared content) from{" "}
        <code>GET /api/v1/community/moderation/reports</code>. Resolve or dismiss
        each report; the API records the decision and enforces admin/editor
        roles regardless of what this page shows.
      </p>

      {!isModerator ? (
        <>
          <ReadOnlyBanner role={user?.role} />
          <div style={{ marginTop: 16 }}>
            <Alert kind="info">
              The moderation queue is available to <strong>admin</strong> and{" "}
              <strong>editor</strong> roles only. You are signed in
              {user?.role ? <> with role <strong>{user.role}</strong></> : null},
              so reports are not loaded here — the API would return 403.
            </Alert>
          </div>
        </>
      ) : (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", margin: "16px 0" }}
            role="group" aria-label="Report status filter">
            {STATUS_FILTERS.map((s) => (
              <button key={s} type="button" onClick={() => setFilter(s)}
                aria-pressed={filter === s}
                style={buttonStyle(filter === s ? "primary" : "secondary")}>
                {s}
              </button>
            ))}
            <button type="button" onClick={() => void load(filter)}
              style={buttonStyle("secondary")}>
              Refresh
            </button>
          </div>

          {notice ? (
            <div style={{ marginBottom: 16 }}>
              <Alert kind={notice.kind}>{notice.text}</Alert>
            </div>
          ) : null}

          {result === null ? (
            <p style={{ color: colors.muted }}>Loading reports…</p>
          ) : !result.ok ? (
            <Alert kind="error">
              <strong>Could not load moderation reports.</strong>
              <p style={{ margin: "8px 0 0" }}>{result.error}</p>
              <p style={{ margin: "8px 0 0", color: colors.muted }}>
                If the moderation endpoint is not deployed yet (404/503) or
                your role lacks access (403), the queue stays unavailable —
                no placeholder reports are shown.
              </p>
            </Alert>
          ) : result.data.length === 0 ? (
            <Alert kind="info">
              <strong>Queue is clear.</strong> The API returned no{" "}
              {filter === "all" ? "" : `${filter} `}reports.
            </Alert>
          ) : (
            <div style={{ display: "grid", gap: 16 }}>
              {result.data.map((report) => (
                <article key={report.id}
                  style={{ background: "#fff", border: `1px solid ${colors.border}`,
                    borderRadius: 14, padding: 20, display: "grid", gap: 10 }}>
                  <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
                    <strong style={{ color: colors.navy }}>
                      {report.targetType ?? "report"}
                      {report.targetLabel ? `: ${report.targetLabel}` : ""}
                    </strong>
                    <span style={{ color: colors.muted, fontSize: 13 }}>
                      status: {report.status ?? "open"}
                      {report.createdAt ? ` · ${report.createdAt}` : ""}
                      {report.targetId ? ` · target ${report.targetId}` : ""}
                    </span>
                  </div>
                  <p style={{ margin: 0, color: colors.navy }}>
                    {report.reason ?? <em style={{ color: colors.muted }}>No reason provided.</em>}
                  </p>
                  <p style={{ margin: 0, color: colors.muted, fontSize: 14 }}>
                    Reported by {report.reporterName ?? report.reporterEmail ?? "unknown"}
                    {report.reporterName && report.reporterEmail ? ` (${report.reporterEmail})` : ""}
                    {" "}· report {report.id}
                  </p>
                  <label style={{ display: "grid", gap: 6, fontSize: 14, fontWeight: 600, color: colors.navy }}>
                    Moderator note (optional)
                    <input
                      style={inputStyle}
                      value={notes[report.id] ?? ""}
                      onChange={(e) => setNotes((n) => ({ ...n, [report.id]: e.target.value }))}
                      placeholder="Why this decision?"
                    />
                  </label>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" disabled={busyId === report.id}
                      onClick={() => void act(report, "resolve")}
                      style={buttonStyle("primary", busyId === report.id)}>
                      {busyId === report.id ? "Working…" : "Resolve"}
                    </button>
                    <button type="button" disabled={busyId === report.id}
                      onClick={() => void act(report, "dismiss")}
                      style={buttonStyle("secondary", busyId === report.id)}>
                      Dismiss
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}
