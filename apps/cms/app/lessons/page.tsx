"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/AuthGate";
import { Alert, Field, ReadOnlyBanner, buttonStyle, colors, inputStyle } from "@/components/ui";
import {
  CEFR_LEVELS,
  CONTENT_STATUSES,
  apiRequest,
  unwrapList,
  type LessonSummary,
} from "@/lib/api";

interface LessonForm {
  title: string;
  level: string;
  skill: string;
  objective: string;
  minutes: string;
  status: string;
}

const EMPTY_FORM: LessonForm = {
  title: "", level: "A1", skill: "", objective: "", minutes: "", status: "draft",
};

function formFromLesson(lesson: LessonSummary): LessonForm {
  return {
    title: lesson.title ?? "",
    level: lesson.level ?? "A1",
    skill: lesson.skill ?? "",
    objective: lesson.objective ?? "",
    minutes: lesson.minutes !== undefined ? String(lesson.minutes) : "",
    status: lesson.status ?? "draft",
  };
}

/**
 * Lesson editing via PATCH /cms/lessons/:id.
 * The contract guarantees the PATCH; a list endpoint (GET /cms/lessons)
 * is attempted for convenience, and if the API does not provide it the
 * page still works by entering a lesson ID manually — fields left blank
 * are omitted from the PATCH body so they are not overwritten.
 * Viewers are read-only: every control is disabled.
 */
export default function LessonsPage() {
  const { user, canMutate } = useAuth();
  const [lessons, setLessons] = useState<LessonSummary[] | null>(null);
  const [listNote, setListNote] = useState<string | null>(null);
  const [lessonId, setLessonId] = useState("");
  const [form, setForm] = useState<LessonForm>(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const payload = await apiRequest<unknown>("/cms/lessons");
      setLessons(unwrapList<LessonSummary>(payload));
      setListNote(null);
    } catch (err) {
      setLessons(null);
      setListNote(
        `Lesson list unavailable (${err instanceof Error ? err.message : "API error"}). ` +
          "Enter a lesson ID below to edit it directly.",
      );
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const pick = (lesson: LessonSummary) => {
    setLessonId(lesson.id);
    setForm(formFromLesson(lesson));
    setNotice(null);
    setError(null);
  };

  const onSave = async (event: FormEvent) => {
    event.preventDefault();
    if (!canMutate) return;
    if (!lessonId.trim()) { setError("Enter or pick a lesson ID first."); return; }
    // Omit blank fields so a partial edit cannot wipe existing content.
    const body: Record<string, unknown> = {};
    if (form.title.trim()) body.title = form.title.trim();
    if (form.level) body.level = form.level;
    if (form.skill.trim()) body.skill = form.skill.trim();
    if (form.objective.trim()) body.objective = form.objective.trim();
    if (form.minutes.trim()) {
      const minutes = Number(form.minutes);
      if (!Number.isFinite(minutes) || minutes < 0) {
        setError("Minutes must be a non-negative number.");
        return;
      }
      body.minutes = minutes;
    }
    if (form.status) body.status = form.status;

    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      await apiRequest(`/cms/lessons/${encodeURIComponent(lessonId.trim())}`, {
        method: "PATCH",
        body,
      });
      setNotice(`Saved lesson ${lessonId.trim()} (${Object.keys(body).join(", ")}).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "The API rejected that change.");
    } finally {
      setBusy(false);
    }
  };

  const set = (key: keyof LessonForm) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });
  const disabled = !canMutate || busy;

  return (
    <section style={{ display: "grid", gap: 20 }}>
      <div>
        <h1 style={{ fontSize: 32, margin: "8px 0" }}>Lessons</h1>
        <p style={{ color: colors.muted, maxWidth: 720, margin: 0 }}>
          Edit lesson metadata and publish status via{" "}
          <code>PATCH /cms/lessons/:id</code>. Blank fields are left unchanged.
        </p>
      </div>

      {!canMutate ? <ReadOnlyBanner role={user?.role} /> : null}
      {notice ? <Alert kind="ok">{notice}</Alert> : null}
      {error ? <Alert kind="error">{error}</Alert> : null}
      {listNote ? <Alert kind="info">{listNote}</Alert> : null}

      {lessons && lessons.length > 0 ? (
        <div style={{ overflowX: "auto", background: "#fff", border: `1px solid ${colors.border}`, borderRadius: 14 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
            <thead>
              <tr>
                {["Title", "Level", "Skill", "Status", "Updated", "Actions"].map((h) => (
                  <th key={h} style={{ textAlign: "start", padding: "12px 16px", borderBottom: `2px solid ${colors.purple}` }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lessons.map((lesson) => (
                <tr key={lesson.id} style={lesson.id === lessonId ? { background: "#F5F3FF" } : undefined}>
                  <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}`, fontWeight: 600 }}>{lesson.title ?? lesson.id}</td>
                  <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}` }}>{lesson.level ?? "—"}</td>
                  <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}` }}>{lesson.skill ?? "—"}</td>
                  <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}` }}>{lesson.status ?? "—"}</td>
                  <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}` }}>{lesson.updatedAt ?? "—"}</td>
                  <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}` }}>
                    <button type="button" onClick={() => pick(lesson)} style={buttonStyle("secondary")}>
                      {canMutate ? "Edit" : "View"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : lessons && lessons.length === 0 ? (
        <Alert kind="info">The API returned an empty lesson list.</Alert>
      ) : null}

      <form
        onSubmit={onSave}
        style={{ display: "grid", gap: 12, background: "#fff", border: `1px solid ${colors.border}`, borderRadius: 14, padding: 20 }}
      >
        <h2 style={{ margin: 0, fontSize: 20, color: colors.purple }}>
          {canMutate ? "Edit lesson" : "Lesson (read-only)"}
        </h2>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
          <Field label="Lesson ID *">
            <input required value={lessonId} onChange={(e) => setLessonId(e.target.value)} placeholder="lesson id" style={inputStyle} />
          </Field>
          <Field label="Title">
            <input disabled={disabled} value={form.title} onChange={set("title")} style={inputStyle} />
          </Field>
          <Field label="CEFR level">
            <select disabled={disabled} value={form.level} onChange={set("level")} style={inputStyle}>
              {CEFR_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </Field>
          <Field label="Skill">
            <input disabled={disabled} value={form.skill} onChange={set("skill")} placeholder="grammar / speaking / …" style={inputStyle} />
          </Field>
          <Field label="Minutes">
            <input disabled={disabled} value={form.minutes} onChange={set("minutes")} inputMode="numeric" style={inputStyle} />
          </Field>
          <Field label="Status">
            <select disabled={disabled} value={form.status} onChange={set("status")} style={inputStyle}>
              {CONTENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Objective">
          <textarea disabled={disabled} value={form.objective} onChange={set("objective")} rows={3} style={inputStyle} />
        </Field>
        <div>
          <button type="submit" disabled={disabled} style={buttonStyle("primary", disabled)}>
            {busy ? "Saving…" : "Save lesson"}
          </button>
        </div>
      </form>
    </section>
  );
}
