import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@lingora/design-tokens';
import {
  Button, Card, CardTitle, Muted, Screen, StateView, TextField,
} from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAppStore } from '../../src/store/useAppStore';
import { st, stf } from '../../src/i18n/studioStrings';
import type { UnavailableReason } from '../../src/lib/apiResult';
import {
  loadLocalStudio, localId, nextDueAt, saveLocalStudio, studioApi,
  type StudioCard, type StudioDeck,
} from '../../src/features/studio/studioApi';
import { SourceBanner } from '../../src/features/studio/StudioChrome';

export default function StudioDecksScreen() {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const [decks, setDecks] = useState<StudioDeck[]>([]);
  const [source, setSource] = useState<'server' | 'local' | 'loading'>('loading');
  const [reason, setReason] = useState<UnavailableReason | undefined>();
  const [deckTitle, setDeckTitle] = useState('');
  const [deckDesc, setDeckDesc] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [front, setFront] = useState('');
  const [back, setBack] = useState('');
  const [reviewIndex, setReviewIndex] = useState<number | null>(null);
  const [showAnswer, setShowAnswer] = useState(false);
  const [busy, setBusy] = useState(false);

  const persistLocal = useCallback(async (next: StudioDeck[]) => {
    const { data } = await loadLocalStudio();
    await saveLocalStudio({ ...data, decks: next.filter((d) => d.source === 'local') });
  }, []);

  const load = useCallback(async () => {
    const result = await studioApi.decks();
    if (result.status === 'ok') {
      setDecks(result.data); setSource('server'); setReason(undefined);
      return;
    }
    const { data } = await loadLocalStudio();
    setDecks(data.decks); setSource('local'); setReason(result.reason);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const selected = decks.find((d) => d.id === selectedId) ?? null;

  const openDeck = async (deck: StudioDeck) => {
    setSelectedId(deck.id); setReviewIndex(null); setShowAnswer(false);
    if (deck.source === 'server' && deck.cards.length === 0 && deck.cardCount > 0) {
      const r = await studioApi.deck(deck.id);
      if (r.status === 'ok' && r.data) {
        setDecks((prev) => prev.map((d) => (d.id === deck.id ? r.data as StudioDeck : d)));
      }
    }
  };

  const createDeck = async () => {
    if (!deckTitle.trim() || busy) return;
    setBusy(true);
    try {
      const input = { title: deckTitle.trim(), description: deckDesc.trim() || undefined };
      const r = await studioApi.createDeck(input);
      if (r.status === 'ok' && r.data) {
        setDecks((prev) => [r.data as StudioDeck, ...prev]); setSource('server');
        setSelectedId((r.data as StudioDeck).id);
      } else {
        const deck: StudioDeck = {
          id: localId('deck'), title: input.title, description: input.description,
          cards: [], cardCount: 0, source: 'local', pendingSync: true,
        };
        const next = [deck, ...decks];
        setDecks(next); await persistLocal(next);
        setSelectedId(deck.id); setSource('local');
        if (r.status === 'unavailable') setReason(r.reason);
      }
      setDeckTitle(''); setDeckDesc('');
    } finally { setBusy(false); }
  };

  const addCard = async () => {
    if (!selected || !front.trim() || !back.trim() || busy) return;
    setBusy(true);
    try {
      let card: StudioCard | null = null;
      if (selected.source === 'server') {
        const r = await studioApi.addCard(selected.id, { front: front.trim(), back: back.trim() });
        if (r.status === 'ok') card = r.data;
      }
      if (!card) {
        card = {
          id: localId('card'), front: front.trim(), back: back.trim(),
          dueAt: new Date().toISOString(), source: 'local',
        };
        if (selected.source === 'server') setSource('local');
      }
      const next = decks.map((d) => (d.id === selected.id
        ? { ...d, cards: [...d.cards, card as StudioCard], cardCount: d.cardCount + 1 }
        : d));
      setDecks(next); await persistLocal(next);
      setFront(''); setBack('');
    } finally { setBusy(false); }
  };

  const grade = async (g: 'again' | 'good' | 'easy') => {
    if (!selected || reviewIndex === null) return;
    const card = selected.cards[reviewIndex];
    if (!card) return;
    let updated: StudioCard = { ...card, dueAt: nextDueAt(g) };
    if (selected.source === 'server' && card.source === 'server') {
      const r = await studioApi.reviewCard(selected.id, card.id, g);
      if (r.status === 'ok' && r.data) updated = r.data;
    }
    const next = decks.map((d) => (d.id === selected.id
      ? { ...d, cards: d.cards.map((c) => (c.id === card.id ? updated : c)) }
      : d));
    setDecks(next); await persistLocal(next);
    setShowAnswer(false);
    setReviewIndex(reviewIndex + 1 < selected.cards.length ? reviewIndex + 1 : null);
  };

  const reviewCard = selected && reviewIndex !== null
    ? selected.cards[reviewIndex] : undefined;

  return (
    <Screen title={st(locale, 'studio.decks')} subtitle={st(locale, 'studio.decksDesc')}>
      <SourceBanner source={source} reason={reason} />
      <Card>
        <CardTitle>{st(locale, 'studio.newDeck')}</CardTitle>
        <TextField label={st(locale, 'studio.deckName')} value={deckTitle} onChangeText={setDeckTitle} />
        <TextField label={st(locale, 'studio.deckDescField')} value={deckDesc} onChangeText={setDeckDesc} />
        <Button
          label={st(locale, 'studio.create')} onPress={() => void createDeck()}
          loading={busy} disabled={!deckTitle.trim()}
        />
      </Card>

      {source === 'loading' ? <StateView state="loading" /> : null}
      {source !== 'loading' && decks.length === 0 ? (
        <StateView state="empty" message={st(locale, 'studio.empty')} />
      ) : null}
      {decks.map((deck) => (
        <Card
          key={deck.id} onPress={() => void openDeck(deck)}
          accessibilityLabel={deck.title}
        >
          <CardTitle>{deck.title}</CardTitle>
          {deck.description ? <Muted>{deck.description}</Muted> : null}
          <Muted>{stf(locale, 'studio.cards', { count: deck.cardCount })}</Muted>
          {deck.source === 'local' ? <Muted>{st(locale, 'studio.localOnly')}</Muted> : null}
        </Card>
      ))}

      {selected ? (
        <Card>
          <CardTitle>{selected.title}</CardTitle>
          {selected.cards.length === 0 ? (
            <Muted>{st(locale, 'studio.noCards')}</Muted>
          ) : reviewCard ? (
            <>
              <Text style={[styles.cardFront, { color: theme.text }]}>{reviewCard.front}</Text>
              {showAnswer ? (
                <>
                  <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{reviewCard.back}</Text>
                  <View style={styles.row}>
                    <Button label={st(locale, 'studio.gradeAgain')} variant="secondary" onPress={() => void grade('again')} />
                    <Button label={st(locale, 'studio.gradeGood')} onPress={() => void grade('good')} />
                    <Button label={st(locale, 'studio.gradeEasy')} variant="secondary" onPress={() => void grade('easy')} />
                  </View>
                </>
              ) : (
                <Button label={st(locale, 'studio.showAnswer')} onPress={() => setShowAnswer(true)} />
              )}
            </>
          ) : (
            <>
              {selected.cards.map((card) => (
                <View key={card.id} style={styles.cardRow}>
                  <Text style={{ color: theme.text, textAlign: 'auto', flex: 1 }}>
                    {card.front} — {card.back}
                  </Text>
                  <Muted>
                    {card.dueAt && new Date(card.dueAt) <= new Date()
                      ? st(locale, 'studio.dueNow')
                      : card.dueAt
                        ? stf(locale, 'studio.due', { date: card.dueAt.slice(0, 10) })
                        : ''}
                  </Muted>
                </View>
              ))}
              <Button
                label={st(locale, 'studio.review')}
                onPress={() => { setReviewIndex(0); setShowAnswer(false); }}
              />
            </>
          )}
          <TextField label={st(locale, 'studio.cardFront')} value={front} onChangeText={setFront} />
          <TextField label={st(locale, 'studio.cardBack')} value={back} onChangeText={setBack} />
          <Button
            label={st(locale, 'studio.addCard')} variant="secondary"
            onPress={() => void addCard()} loading={busy}
            disabled={!front.trim() || !back.trim()}
          />
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  cardRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center', minHeight: 36 },
  cardFront: {
    fontSize: typography.sizes.subtitle, fontWeight: '700',
    textAlign: 'auto', paddingVertical: spacing.md,
  },
});
