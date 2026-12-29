"use client";

import { useEffect, useState } from "react";
import { ListShell } from "@/components/ListShell";
import { useAuth } from "@/components/AuthGate";
import { fetchList, type ApiResult, type UserSummary } from "@/lib/api";

export default function UsersPage() {
  const { user } = useAuth();
  const [result, setResult] = useState<ApiResult<UserSummary> | null>(null);
  useEffect(() => {
    let cancelled = false;
    // Admin-only endpoint: non-admin roles will get 401/403 from the API,
    // which ListShell renders as an honest error state.
    fetchList<UserSummary>("/admin/users").then((r) => { if (!cancelled) setResult(r); });
    return () => { cancelled = true; };
  }, []);
  if (!result) return <p style={{ color: "#475569" }}>Loading users…</p>;
  return (
    <ListShell
      title="Users"
      description={`Accounts and plans from the admin API. You are signed in${user?.role ? ` with role ${user.role}` : ""}; this page needs an admin role, and the API enforces that.`}
      result={result}
      columns={[
        { label: "Email", value: (r) => r.email ?? "—" },
        { label: "Display name", value: (r) => r.displayName ?? "—" },
        { label: "Role", value: (r) => r.role ?? "—" },
        { label: "Plan", value: (r) => r.plan ?? "—" },
        { label: "Created", value: (r) => r.createdAt ?? "—" },
      ]}
    />
  );
}
