"use client";

import { useAuth } from "@/components/AuthGate";

const sections = [
  {
    href: "/courses",
    title: "Courses",
    body: "CEFR course tree (MVP A1–B1, roadmap A0–C2): units, lessons, exercises, publish state.",
  },
  {
    href: "/lessons",
    title: "Lessons",
    body: "Edit lesson title, level, skill, objective, minutes and publish status (PATCH /cms/lessons/:id).",
  },
  {
    href: "/vocabulary",
    title: "Vocabulary",
    body: "Dictionary entries: create/edit headword, part of speech, IPA, fa/en definitions, status.",
  },
  {
    href: "/moderation",
    title: "Moderation",
    body: "Community report queue: review, resolve or dismiss reports. Admin/editor role required by the API.",
  },
  {
    href: "/users",
    title: "Users",
    body: "Learner/author/reviewer/admin accounts and plans. Admin role required by the API.",
  },
];

export default function DashboardPage() {
  const { user, canMutate } = useAuth();
  return (
    <section>
      <h1 style={{ fontSize: 32, margin: "8px 0" }}>Dashboard</h1>
      <p style={{ color: "#475569", maxWidth: 720 }}>
        Signed in as {user?.displayName ?? user?.email ?? "CMS user"}
        {user?.role ? <> with role <strong>{user.role}</strong></> : null}
        {canMutate ? "." : " — read-only: create/edit controls are disabled."}{" "}
        Pages fetch live from the LINGORA API (<code>NEXT_PUBLIC_API_URL</code>)
        with your session token and show empty or error states when the API
        is unreachable or rejects the request — no fake data is presented
        as real.
      </p>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 16, marginTop: 24 }}>
        {sections.map((s) => (
          <a
            key={s.href}
            href={s.href}
            style={{
              background: "#fff", border: "1px solid #E2E8F0", borderRadius: 14,
              padding: 20, textDecoration: "none", color: "#0B1026",
            }}
          >
            <h2 style={{ margin: "0 0 8px", fontSize: 20, color: "#7C3AED" }}>{s.title}</h2>
            <p style={{ margin: 0, color: "#475569", fontSize: 15 }}>{s.body}</p>
          </a>
        ))}
      </div>
    </section>
  );
}
