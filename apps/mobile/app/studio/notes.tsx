import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing } from '@lingora/design-tokens';
import {
  Body, Button, Card, CardTitle, Muted, Screen, StateView, TextField,
} from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAppStore } from '../../src/store/useAppStore';
import { st } from '../../src/i18n/studioStrings';
import type { UnavailableReason } from '../../src/lib/apiResult';
import {
  loadLocalStudio, localId, saveLocalStudio, studioApi, type StudioNote,
} from '../../src/features/studio/studioApi';
import { SourceBanner } from '../../src/features/studio/StudioChrome';

export default function StudioNotesScreen() {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const [notes, setNotes] = useState<StudioNote[]>([]);
  const [source, setSource] = useState<'server' | 'local' | 'loading'>('loading');
  const [reason, setReason] = useState<UnavailableReason | undefined>();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tags, setTags] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const persistLocal = useCallback(async (next: StudioNote[]) => {
    const { data } = await loadLocalStudio();
    await saveLocalStudio({ ...data, notes: next.filter((n) => n.source === 'local') });
  }, []);

  const load = useCallback(async () => {
    const result = await studioApi.notes();
    if (result.status === 'ok') {
      setNotes(result.data); setSource('server'); setReason(undefined);
      return;
    }
    const { data } = await loadLocalStudio();
    setNotes(data.notes); setSource('local'); setReason(result.reason);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const sorted = [...notes].sort((a, b) =>
    Number(b.pinned) - Number(a.pinned)
    || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));

  const save = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    const input = {
      title: title.trim(), body: body.trim(),
      tags: tags.split(',').map((t) => t.trim()).filter(Boolean),
    };
    try {
      if (editingId) {
        const existing = notes.find((n) => n.id === editingId);
        if (existing?.source === 'server') {
          const r = await studioApi.updateNote(editingId, input);
          if (r.status === 'ok' && r.data) {
            setNotes((prev) => prev.map((n) => (n.id === editingId ? r.data as StudioNote : n)));
          } else {
            // Honest local copy of the edit; server row unchanged.
            const localCopy: StudioNote = {
              ...existing, ...input, id: localId('note'),
              source: 'local', pendingSync: true, updatedAt: new Date().toISOString(),
            };
            const next = [...notes, localCopy];
            setNotes(next); await persistLocal(next);
            setSource('local');
            if (r.status === 'unavailable') setReason(r.reason);
          }
        } else {
          const next = notes.map((n) => (n.id === editingId
            ? { ...n, ...input, updatedAt: new Date().toISOString(), pendingSync: true } : n));
          setNotes(next); await persistLocal(next);
        }
      } else {
        const r = await studioApi.createNote(input);
        if (r.status === 'ok' && r.data) {
          setNotes((prev) => [r.data as StudioNote, ...prev]); setSource('server');
        } else {
          const note: StudioNote = {
            id: localId('note'), ...input, pinned: false, source: 'local',
            pendingSync: true, createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          const next = [note, ...notes];
          setNotes(next); await persistLocal(next);
          setSource('local');
          if (r.status === 'unavailable') setReason(r.reason);
        }
      }
      setTitle(''); setBody(''); setTags(''); setEditingId(null);
    } finally { setBusy(false); }
  };

  const remove = async (note: StudioNote) => {
    if (note.source === 'server') await studioApi.deleteNote(note.id);
    const next = notes.filter((n) => n.id !== note.id);
    setNotes(next); await persistLocal(next);
  };

  const togglePin = async (note: StudioNote) => {
    if (note.source === 'server') {
      const r = await studioApi.updateNote(note.id, { pinned: !note.pinned });
      if (r.status !== 'ok') return;
    }
    const next = notes.map((n) => (n.id === note.id ? { ...n, pinned: !n.pinned } : n));
    setNotes(next); await persistLocal(next);
  };

  return (
    <Screen title={st(locale, 'studio.notes')} subtitle={st(locale, 'studio.notesDesc')}>
      <SourceBanner source={source} reason={reason} />
      <Card>
        <CardTitle>{editingId ? st(locale, 'studio.edit') : st(locale, 'studio.newNote')}</CardTitle>
        <TextField label={st(locale, 'studio.titleField')} value={title} onChangeText={setTitle} />
        <TextField
          label={st(locale, 'studio.bodyField')} value={body} onChangeText={setBody}
          placeholder={st(locale, 'studio.notePlaceholder')} multiline
        />
        <TextField label={st(locale, 'studio.tagsField')} value={tags} onChangeText={setTags} />
        <View style={styles.row}>
          <Button label={st(locale, 'studio.save')} onPress={() => void save()} loading={busy} disabled={!title.trim()} />
          {editingId ? (
            <Button
              label={st(locale, 'studio.cancel')} variant="ghost"
              onPress={() => { setEditingId(null); setTitle(''); setBody(''); setTags(''); }}
            />
          ) : null}
        </View>
      </Card>

      {source === 'loading' ? <StateView state="loading" /> : null}
      {source !== 'loading' && sorted.length === 0 ? (
        <StateView state="empty" message={st(locale, 'studio.empty')} />
      ) : null}
      {sorted.map((note) => (
        <Card key={note.id}>
          <CardTitle>{note.pinned ? `★ ${note.title}` : note.title}</CardTitle>
          {note.body ? <Body>{note.body}</Body> : null}
          {note.tags.length > 0 ? (
            <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
              {note.tags.map((t) => `#${t}`).join(' ')}
            </Text>
          ) : null}
          {note.source === 'local' ? <Muted>{st(locale, 'studio.localOnly')}</Muted> : null}
          <View style={styles.row}>
            <Button
              label={note.pinned ? st(locale, 'studio.unpin') : st(locale, 'studio.pin')}
              variant="secondary" onPress={() => void togglePin(note)}
            />
            <Button
              label={st(locale, 'studio.edit')} variant="secondary"
              onPress={() => {
                setEditingId(note.id); setTitle(note.title);
                setBody(note.body); setTags(note.tags.join(', '));
              }}
            />
            <Button label={st(locale, 'studio.delete')} variant="ghost" onPress={() => void remove(note)} />
          </View>
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
});
