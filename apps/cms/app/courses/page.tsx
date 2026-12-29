"use client";

import { useEffect, useState } from "react";
import { ListShell } from "@/components/ListShell";
import { fetchList, type ApiResult, type CourseSummary } from "@/lib/api";

export default function CoursesPage() {
  const [result, setResult] = useState<ApiResult<CourseSummary> | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetchList<CourseSummary>("/courses").then((r) => { if (!cancelled) setResult(r); });
    return () => { cancelled = true; };
  }, []);
  if (!result) return <p style={{ color: "#475569" }}>Loading courses…</p>;
  return (
    <ListShell
      title="Courses"
      description="CEFR courses from the API (MVP A1–B1), fetched with your CMS session token. Lesson metadata/status editing lives under Lessons; learners only see published content."
      result={result}
      columns={[
        { label: "Title", value: (r) => r.title ?? "—" },
        { label: "Level", value: (r) => r.level ?? "—" },
        { label: "Status", value: (r) => r.status ?? "—" },
        { label: "Updated", value: (r) => r.updatedAt ?? "—" },
      ]}
    />
  );
}
