"use client";

import { useAuth } from "@/components/AuthGate";

// Premium Hybrid tokens (mirrors packages/design-tokens; keep in sync).
const navy = "#0B1026";
const cyan = "#06B6D4";

const nav = [
  { href: "/", label: "Dashboard" },
  { href: "/courses", label: "Courses" },
  { href: "/lessons", label: "Lessons" },
  { href: "/vocabulary", label: "Vocabulary" },
  { href: "/users", label: "Users" },
];

// Moderation is admin/editor only (API enforces RBAC; nav mirrors it).
const moderationNav = { href: "/moderation", label: "Moderation" };

export function Header() {
  const { user, signedIn, canMutate, logout } = useAuth();
  return (
    <header
      style={{
        background: navy, color: "#fff", padding: "16px 24px",
        display: "flex", alignItems: "center", gap: 32, flexWrap: "wrap",
      }}
    >
      <strong style={{ fontSize: 20, letterSpacing: 1 }}>
        LINGORA <span style={{ color: cyan }}>CMS</span>
      </strong>
      {signedIn ? (
        <nav style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
          {[...nav, ...(["admin", "editor"].includes((user?.role ?? "").toLowerCase())
            ? [moderationNav] : [])].map((item) => (
            <a key={item.href} href={item.href} style={{ color: "#fff", textDecoration: "none", fontSize: 15 }}>
              {item.label}
            </a>
          ))}
        </nav>
      ) : null}
      <span style={{ marginInlineStart: "auto", display: "flex", gap: 16, alignItems: "center", fontSize: 13 }}>
        {signedIn ? (
          <>
            <span style={{ color: "#A78BFA" }}>
              {user?.displayName ?? user?.email ?? "Signed in"}
              {user?.role ? ` · role: ${user.role}` : " · role: unknown"}
              {canMutate ? "" : " · read-only"}
            </span>
            <button
              type="button"
              onClick={logout}
              style={{
                background: "transparent", color: "#fff", border: "1px solid #475569",
                borderRadius: 999, padding: "6px 14px", cursor: "pointer", fontSize: 13,
              }}
            >
              Log out
            </button>
          </>
        ) : (
          <span style={{ color: "#A78BFA" }}>Sign in required</span>
        )}
      </span>
    </header>
  );
}
