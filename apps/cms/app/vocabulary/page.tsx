"use client";

import { Fragment, useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/AuthGate";
import { Alert, Field, ReadOnlyBanner, buttonStyle, colors, inputStyle } from "@/components/ui";
import {
  CEFR_LEVELS,
  CONTENT_STATUSES,
  apiRequest,
  unwrapList,
  type VocabularyEntry,
} from "@/lib/api";

interface VocabForm {
  headword: string;
  partOfSpeech: string;
  phonetic: string;
  level: string;
  definitionEn: string;
  definitionFa: string;
  example: string;
  status: string;
}

const EMPTY_FORM: VocabForm = {
  headword: "",
  partOfSpeech: "",
  phonetic: "",
  level: "A1",
  definitionEn: "",
  definitionFa: "",
  example: "",
  status: "draft",
};

function formFromEntry(entry: VocabularyEntry): VocabForm {
  return {
    headword: entry.headword ?? "",
    partOfSpeech: entry.partOfSpeech ?? "",
    phonetic: entry.phonetic ?? "",
    level: entry.level ?? "A1",
    definitionEn: entry.definitionEn ?? "",
    definitionFa: entry.definitionFa ?? "",
    example: entry.example ?? "",
    status: entry.status ?? "draft",
  };
}

function VocabFields({
  form,
  setForm,
  disabled,
}: {
  form: VocabForm;
  setForm: (form: VocabForm) => void;
  disabled: boolean;
}) {
  const set = (key: keyof VocabForm) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 12 }}>
      <Field label="Headword *">
        <input required disabled={disabled} value={form.headword} onChange={set("headword")} style={inputStyle} />
      </Field>
      <Field label="Part of speech">
        <input disabled={disabled} value={form.partOfSpeech} onChange={set("partOfSpeech")} placeholder="noun / verb / …" style={inputStyle} />
      </Field>
      <Field label="Phonetic (IPA)">
        <input disabled={disabled} value={form.phonetic} onChange={set("phonetic")} placeholder="/həˈləʊ/" style={inputStyle} />
      </Field>
      <Field label="CEFR level">
        <select disabled={disabled} value={form.level} onChange={set("level")} style={inputStyle}>
          {CEFR_LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
      </Field>
      <Field label="Definition (English)">
        <input disabled={disabled} value={form.definitionEn} onChange={set("definitionEn")} style={inputStyle} />
      </Field>
      <Field label="Definition (فارسی)">
        <input disabled={disabled} value={form.definitionFa} onChange={set("definitionFa")} dir="auto" style={inputStyle} />
      </Field>
      <Field label="Example">
        <input disabled={disabled} value={form.example} onChange={set("example")} style={inputStyle} />
      </Field>
      <Field label="Status">
        <select disabled={disabled} value={form.status} onChange={set("status")} style={inputStyle}>
          {CONTENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
      </Field>
    </div>
  );
}

/**
 * Vocabulary CRUD via the CMS API:
 * GET/POST /cms/vocabulary, PATCH /cms/vocabulary/:id (fields and/or status).
 * Viewers see the same list with every mutation control disabled.
 */
export default function VocabularyPage() {
  const { user, canMutate } = useAuth();
  const [entries, setEntries] = useState<VocabularyEntry[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState<VocabForm>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<VocabForm>(EMPTY_FORM);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const payload = await apiRequest<unknown>("/cms/vocabulary");
      setEntries(unwrapList<VocabularyEntry>(payload));
    } catch (err) {
      setEntries(null);
      setLoadError(err instanceof Error ? err.message : "Could not load vocabulary.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const run = async (key: string, action: () => Promise<string>) => {
    setBusy(key);
    setNotice(null);
    setActionError(null);
    try {
      setNotice(await action());
      await load();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "The API rejected that change.");
    } finally {
      setBusy(null);
    }
  };

  const onCreate = (event: FormEvent) => {
    event.preventDefault();
    if (!canMutate) return;
    void run("create", async () => {
      await apiRequest("/cms/vocabulary", { method: "POST", body: createForm });
      setCreateForm(EMPTY_FORM);
      return `Created “${createForm.headword}” (${createForm.status}).`;
    });
  };

  const onSaveEdit = (event: FormEvent) => {
    event.preventDefault();
    if (!canMutate || !editingId) return;
    const id = editingId;
    void run(`edit-${id}`, async () => {
      await apiRequest(`/cms/vocabulary/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: editForm,
      });
      setEditingId(null);
      return `Saved “${editForm.headword}”.`;
    });
  };

  const onStatusChange = (entry: VocabularyEntry, status: string) => {
    if (!canMutate) return;
    void run(`status-${entry.id}`, async () => {
      await apiRequest(`/cms/vocabulary/${encodeURIComponent(entry.id)}`, {
        method: "PATCH",
        body: { status },
      });
      return `“${entry.headword ?? entry.id}” is now ${status}.`;
    });
  };

  return (
    <section style={{ display: "grid", gap: 20 }}>
      <div>
        <h1 style={{ fontSize: 32, margin: "8px 0" }}>Vocabulary</h1>
        <p style={{ color: colors.muted, maxWidth: 720, margin: 0 }}>
          Dictionary entries from <code>GET /cms/vocabulary</code>. Create,
          edit and status changes go through the API with your Bearer token;
          lifecycle: draft → in_review → published → archived.
        </p>
      </div>

      {!canMutate ? <ReadOnlyBanner role={user?.role} /> : null}
      {notice ? <Alert kind="ok">{notice}</Alert> : null}
      {actionError ? <Alert kind="error">{actionError}</Alert> : null}

      <form
        onSubmit={onCreate}
        style={{ display: "grid", gap: 12, background: "#fff", border: `1px solid ${colors.border}`, borderRadius: 14, padding: 20 }}
      >
        <h2 style={{ margin: 0, fontSize: 20, color: colors.purple }}>New entry</h2>
        <VocabFields form={createForm} setForm={setCreateForm} disabled={!canMutate || busy === "create"} />
        <div>
          <button type="submit" disabled={!canMutate || busy === "create"} style={buttonStyle("primary", !canMutate || busy === "create")}>
            {busy === "create" ? "Creating…" : "Create entry"}
          </button>
        </div>
      </form>

      {loadError ? (
        <Alert kind="error">
          <strong>Could not load vocabulary.</strong>
          <p style={{ margin: "8px 0 0" }}>{loadError}</p>
          <p style={{ margin: "8px 0 0" }}>
            <button type="button" onClick={() => void load()} style={buttonStyle("secondary")}>Retry</button>
          </p>
        </Alert>
      ) : entries === null ? (
        <p style={{ color: colors.muted }}>Loading vocabulary…</p>
      ) : entries.length === 0 ? (
        <Alert kind="info">The API returned an empty vocabulary list. Create the first entry above.</Alert>
      ) : (
        <div style={{ overflowX: "auto", background: "#fff", border: `1px solid ${colors.border}`, borderRadius: 14 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 15 }}>
            <thead>
              <tr>
                {["Headword", "Part of speech", "Level", "Definition (fa)", "Status", "Updated", "Actions"].map((h) => (
                  <th key={h} style={{ textAlign: "start", padding: "12px 16px", borderBottom: `2px solid ${colors.purple}` }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <Fragment key={entry.id}>
                  <tr>
                    <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}`, fontWeight: 600 }}>
                      {entry.headword ?? "—"}
                      {entry.phonetic ? <span style={{ color: colors.muted, fontWeight: 400 }}> {entry.phonetic}</span> : null}
                    </td>
                    <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}` }}>{entry.partOfSpeech ?? "—"}</td>
                    <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}` }}>{entry.level ?? "—"}</td>
                    <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}` }} dir="auto">{entry.definitionFa ?? "—"}</td>
                    <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}` }}>
                      <select
                        aria-label={`Status for ${entry.headword ?? entry.id}`}
                        value={entry.status ?? "draft"}
                        disabled={!canMutate || busy === `status-${entry.id}`}
                        onChange={(e) => onStatusChange(entry, e.target.value)}
                        style={{ ...inputStyle, width: "auto", padding: "6px 8px" }}
                      >
                        {CONTENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                        {entry.status && !(CONTENT_STATUSES as readonly string[]).includes(entry.status) ? (
                          <option value={entry.status}>{entry.status}</option>
                        ) : null}
                      </select>
                    </td>
                    <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}` }}>{entry.updatedAt ?? "—"}</td>
                    <td style={{ padding: "12px 16px", borderBottom: `1px solid ${colors.border}` }}>
                      <button
                        type="button"
                        disabled={!canMutate}
                        style={buttonStyle("secondary", !canMutate)}
                        onClick={() => {
                          setEditingId(editingId === entry.id ? null : entry.id);
                          setEditForm(formFromEntry(entry));
                        }}
                      >
                        {editingId === entry.id ? "Close" : "Edit"}
                      </button>
                    </td>
                  </tr>
                  {editingId === entry.id ? (
                    <tr key={`${entry.id}-edit`}>
                      <td colSpan={7} style={{ padding: 16, borderBottom: `1px solid ${colors.border}`, background: "#F8FAFC" }}>
                        <form onSubmit={onSaveEdit} style={{ display: "grid", gap: 12 }}>
                          <VocabFields form={editForm} setForm={setEditForm} disabled={!canMutate || busy === `edit-${entry.id}`} />
                          <div style={{ display: "flex", gap: 12 }}>
                            <button type="submit" disabled={!canMutate || busy === `edit-${entry.id}`} style={buttonStyle("primary", !canMutate || busy === `edit-${entry.id}`)}>
                              {busy === `edit-${entry.id}` ? "Saving…" : "Save changes"}
                            </button>
                            <button type="button" onClick={() => setEditingId(null)} style={buttonStyle("secondary")}>Cancel</button>
                          </div>
                        </form>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
