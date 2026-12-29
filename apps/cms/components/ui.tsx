import type { CSSProperties, ReactNode } from "react";

/** Premium Hybrid inline styles shared by CMS forms (mirrors design tokens). */
export const colors = {
  navy: "#0B1026",
  purple: "#7C3AED",
  cyan: "#06B6D4",
  muted: "#475569",
  border: "#E2E8F0",
  danger: "#DC2626",
  dangerBg: "#FEF2F2",
  dangerBorder: "#FECACA",
  okBg: "#ECFDF5",
  okBorder: "#A7F3D0",
} as const;

export const inputStyle: CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  padding: "10px 12px",
  border: `1px solid ${colors.border}`,
  borderRadius: 10,
  fontSize: 15,
  fontFamily: "inherit",
  background: "#fff",
  color: colors.navy,
};

export function buttonStyle(variant: "primary" | "secondary" = "primary", disabled = false): CSSProperties {
  return {
    background: variant === "primary" ? colors.purple : "#fff",
    color: variant === "primary" ? "#fff" : colors.navy,
    border: `1px solid ${variant === "primary" ? colors.purple : colors.border}`,
    borderRadius: 999,
    padding: "9px 18px",
    fontSize: 15,
    fontWeight: 600,
    cursor: disabled ? "not-allowed" : "pointer",
    opacity: disabled ? 0.45 : 1,
  };
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label style={{ display: "grid", gap: 6, fontSize: 14, fontWeight: 600, color: colors.navy }}>
      {label}
      {children}
    </label>
  );
}

export function Alert({ kind, children }: { kind: "error" | "ok" | "info"; children: ReactNode }) {
  const style: CSSProperties =
    kind === "error"
      ? { background: colors.dangerBg, border: `1px solid ${colors.dangerBorder}`, color: colors.danger }
      : kind === "ok"
        ? { background: colors.okBg, border: `1px solid ${colors.okBorder}`, color: colors.navy }
        : { background: "#fff", border: `1px dashed #CBD5E1`, color: colors.muted };
  return (
    <div role={kind === "error" ? "alert" : "status"} style={{ ...style, borderRadius: 14, padding: 16 }}>
      {children}
    </div>
  );
}

export function ReadOnlyBanner({ role }: { role?: string }) {
  return (
    <Alert kind="info">
      You are signed in{role ? <> with role <strong>{role}</strong></> : null} — this
      role is <strong>read-only</strong> in the CMS, so create/edit/status
      controls are disabled. The API enforces the same rule (403).
    </Alert>
  );
}
