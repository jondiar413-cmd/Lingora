import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MVP_LEVELS, type CefrLevel } from '@lingora/shared';
import { radius, spacing, typography } from '@lingora/design-tokens';
import { Button, Card, Screen, StateView } from '../src/components';
import { useTheme } from '../src/theme/useTheme';
import { seedDictionary, type DictionaryEntry } from '../src/data/seed';
import { searchDictionary } from '../src/features/dictionary/searchDictionary';
import {
  saveDictionaryEntry,
  searchDictionaryApi,
} from '../src/features/dictionary/apiDictionary';
import { minTouchTarget } from '../src/theme/tokens';
import { useAppStore } from '../src/store/useAppStore';
import { translate } from '../src/i18n';
import { speak } from '../src/features/speech/tts';

type Source = 'loading' | 'api' | 'seed-fallback';

export default function DictionaryScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<CefrLevel | undefined>(undefined);
  const [apiResults, setApiResults] = useState<DictionaryEntry[] | null>(null);
  const [source, setSource] = useState<Source>('loading');
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [needsAuth, setNeedsAuth] = useState(false);
  const requestSeq = useRef(0);

  // Live search: GET /dictionary/search?q=… (debounced). On any API
  // failure we fall back to the local seed dictionary and label it as
  // such — seed results are never presented as live API results.
  useEffect(() => {
    const seq = ++requestSeq.current;
    setSource('loading');
    const timer = setTimeout(() => {
      searchDictionaryApi(query)
        .then((entries) => {
          if (requestSeq.current !== seq) return;
          setApiResults(entries);
          setSource('api');
        })
        .catch(() => {
          if (requestSeq.current !== seq) return;
          setApiResults(null);
          setSource('seed-fallback');
        });
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const results = useMemo(() => {
    const base =
      source === 'api' && apiResults !== null
        ? apiResults
        : searchDictionary(seedDictionary, query, undefined);
    return level ? base.filter((e) => e.level === level) : base;
  }, [source, apiResults, query, level]);

  const onSave = async (entry: DictionaryEntry) => {
    setSaveMessage(null);
    setNeedsAuth(false);
    setSavingId(entry.id);
    const result = await saveDictionaryEntry(entry.id);
    setSavingId(null);
    if (result.ok) {
      setSavedIds((ids) => (ids.includes(entry.id) ? ids : [...ids, entry.id]));
      setSaveMessage(`Saved “${entry.headword}” to your vocabulary.`);
    } else {
      setSaveMessage(result.message);
      setNeedsAuth(result.needsAuth);
    }
  };

  return (
    <Screen title="Dictionary" subtitle="Smart dictionary — English ⇄ فارسی">
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Search English or فارسی…"
        placeholderTextColor={theme.textMuted}
        accessibilityLabel="Search dictionary"
        autoCapitalize="none"
        autoCorrect={false}
        style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.surface }]}
      />
      <View style={styles.row}>
        <Button
          label="All levels"
          variant={level === undefined ? 'primary' : 'secondary'}
          onPress={() => setLevel(undefined)}
        />
        {MVP_LEVELS.map((l) => (
          <Button
            key={l}
            label={l}
            variant={level === l ? 'primary' : 'secondary'}
            onPress={() => setLevel(l)}
          />
        ))}
      </View>

      <Text style={{ color: theme.textMuted, textAlign: 'auto', fontSize: typography.sizes.caption }}>
        {source === 'loading'
          ? 'Searching the dictionary API… (showing local seed entries meanwhile)'
          : source === 'api'
            ? 'Live results from the dictionary API.'
            : 'Dictionary API unreachable — showing local seed entries (offline fallback).'}
      </Text>

      {saveMessage ? (
        <Card>
          <Text accessibilityRole="alert" style={{ color: theme.text, textAlign: 'auto' }}>
            {saveMessage}
          </Text>
          {needsAuth ? (
            <Button label="Sign in" onPress={() => router.push('/auth/login')} />
          ) : null}
        </Card>
      ) : null}

      {results.length === 0 ? (
        <StateView
          state="empty"
          message={
            source === 'api'
              ? `No dictionary entries match “${query}”.`
              : `No entries match “${query}” in the seed dictionary, and the API is unreachable.`
          }
        />
      ) : (
        results.map((entry) => (
          <Card key={entry.id}>
            <View style={styles.row}>
              <Text style={[styles.headword, { color: theme.text }]}>{entry.headword}</Text>
              {entry.phonetic ? <Text style={{ color: theme.textMuted }}>{entry.phonetic}</Text> : null}
              <Text style={{ color: theme.primary, fontWeight: '600' }}>{entry.level}</Text>
            </View>
            {entry.partOfSpeech ? (
              <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{entry.partOfSpeech}</Text>
            ) : null}
            {entry.definitionEn ? (
              <Text style={{ color: theme.text, textAlign: 'auto' }}>{entry.definitionEn}</Text>
            ) : null}
            {entry.definitionFa ? (
              <Text style={{ color: theme.text, textAlign: 'auto' }}>{entry.definitionFa}</Text>
            ) : null}
            {entry.example ? (
              <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>“{entry.example}”</Text>
            ) : null}
            {entry.collocations.length ? (
              <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
                Collocations: {entry.collocations.join(' · ')}
              </Text>
            ) : null}
            <View style={styles.row}>
              <Button
                label={translate(locale, 'dictionary.listenWord')}
                variant="ghost"
                onPress={() => speak(entry.headword)}
              />
              {entry.example ? (
                <Button
                  label={translate(locale, 'dictionary.listenExample')}
                  variant="ghost"
                  onPress={() => speak(entry.example)}
                />
              ) : null}
            </View>
            <Button
              label={savedIds.includes(entry.id) ? 'Saved ✓' : 'Save word'}
              variant="secondary"
              disabled={savedIds.includes(entry.id)}
              loading={savingId === entry.id}
              onPress={() => onSave(entry)}
            />
          </Card>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1, borderRadius: radius.md, minHeight: minTouchTarget,
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm,
    fontSize: typography.sizes.body, textAlign: 'auto',
  },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' },
  headword: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
});
