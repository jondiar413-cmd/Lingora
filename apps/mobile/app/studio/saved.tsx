import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '@lingora/design-tokens';
import {
  Button, Card, CardTitle, ChipRow, Muted, Screen, StateView, TextField,
} from '../../src/components';
import { useAppStore } from '../../src/store/useAppStore';
import { st, type StudioKey } from '../../src/i18n/studioStrings';
import type { UnavailableReason } from '../../src/lib/apiResult';
import {
  loadLocalStudio, localId, saveLocalStudio, studioApi, type SavedItem,
} from '../../src/features/studio/studioApi';
import { SourceBanner } from '../../src/features/studio/StudioChrome';

// Server SavedContentKind enum.
const KINDS = ['vocabulary', 'lesson', 'course', 'exam', 'external'] as const;
type Kind = (typeof KINDS)[number];

export default function StudioSavedScreen() {
  const locale = useAppStore((s) => s.locale);
  const [items, setItems] = useState<SavedItem[]>([]);
  const [source, setSource] = useState<'server' | 'local' | 'loading'>('loading');
  const [reason, setReason] = useState<UnavailableReason | undefined>();
  const [kind, setKind] = useState<Kind>('vocabulary');
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const persistLocal = useCallback(async (next: SavedItem[]) => {
    const { data } = await loadLocalStudio();
    await saveLocalStudio({ ...data, saved: next.filter((i) => i.source === 'local') });
  }, []);

  const load = useCallback(async () => {
    const r = await studioApi.saved();
    if (r.status === 'ok') {
      setItems(r.data); setSource('server'); setReason(undefined);
      return;
    }
    const { data } = await loadLocalStudio();
    setItems(data.saved); setSource('local'); setReason(r.reason);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const add = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      const input = { kind, title: title.trim(), note: note.trim() || undefined };
      const r = await studioApi.createSaved(input);
      if (r.status === 'ok' && r.data) {
        setItems((prev) => [r.data as SavedItem, ...prev]); setSource('server');
      } else {
        const item: SavedItem = {
          id: localId('saved'), ...input, source: 'local', pendingSync: true,
          createdAt: new Date().toISOString(),
        };
        const next = [item, ...items];
        setItems(next); await persistLocal(next);
        setSource('local');
        if (r.status === 'unavailable') setReason(r.reason);
      }
      setTitle(''); setNote('');
    } finally { setBusy(false); }
  };

  const remove = async (item: SavedItem) => {
    if (item.source === 'server') await studioApi.deleteSaved(item.id);
    const next = items.filter((i) => i.id !== item.id);
    setItems(next); await persistLocal(next);
  };

  return (
    <Screen title={st(locale, 'studio.saved')} subtitle={st(locale, 'studio.savedDesc')}>
      <SourceBanner source={source} reason={reason} />
      <Card>
        <CardTitle>{st(locale, 'studio.savedAdd')}</CardTitle>
        <ChipRow
          accessibilityLabel={st(locale, 'studio.savedKind')}
          options={KINDS.map((k) => ({
            id: k, label: st(locale, `studio.kind.${k}` as StudioKey),
          }))}
          value={kind}
          onChange={setKind}
        />
        <TextField label={st(locale, 'studio.savedTitleField')} value={title} onChangeText={setTitle} />
        <TextField label={st(locale, 'studio.savedNoteField')} value={note} onChangeText={setNote} />
        <Button
          label={st(locale, 'studio.add')} onPress={() => void add()}
          loading={busy} disabled={!title.trim()}
        />
      </Card>

      {source === 'loading' ? <StateView state="loading" /> : null}
      {source !== 'loading' && items.length === 0 ? (
        <StateView state="empty" message={st(locale, 'studio.empty')} />
      ) : null}
      {items.map((item) => (
        <Card key={item.id}>
          <CardTitle>{item.title}</CardTitle>
          <Muted>
            {`${KINDS.includes(item.kind as Kind) ? st(locale, `studio.kind.${item.kind}` as StudioKey) : item.kind}${item.createdAt ? ` · ${item.createdAt.slice(0, 10)}` : ''}`}
          </Muted>
          {item.note ? <Muted>{item.note}</Muted> : null}
          {item.source === 'local' ? <Muted>{st(locale, 'studio.localOnly')}</Muted> : null}
          <View style={styles.row}>
            <Button label={st(locale, 'studio.delete')} variant="ghost" onPress={() => void remove(item)} />
          </View>
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
});
