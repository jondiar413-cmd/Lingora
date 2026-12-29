import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@lingora/design-tokens';
import {
  Body, Button, Card, CardTitle, Muted, Screen, SectionTitle, StateView,
} from '../src/components';
import { useTheme } from '../src/theme/useTheme';
import { useAppStore } from '../src/store/useAppStore';
import { translate, type TranslationKey } from '../src/i18n';
import { allSeedLessons, seedDictionary, seedFlashcards } from '../src/data/seed';
import { useOfflineStore } from '../src/features/offline/useOfflineStore';
import { SyncStatusCard } from '../src/features/offline/SyncStatusCard';
import { catalogToDownload, fetchCatalog, type CatalogItem } from '../src/features/offline/syncApi';
import type { DownloadKind } from '../src/features/offline/localStore';

/** Bundled seed catalog (labeled) used until the server catalog is live. */
function seedCatalog(): CatalogItem[] {
  return [
    ...allSeedLessons.map((lesson) => ({
      id: `dl-${lesson.id}`, kind: 'lesson' as DownloadKind,
      title: lesson.title, description: `${lesson.level} · ${lesson.skill} · ${lesson.minutes} min`,
      payload: { lesson: { ...lesson } },
    })),
    {
      id: 'dl-vocab-core', kind: 'vocabulary' as DownloadKind,
      title: 'Core vocabulary (A1–B1)', description: `${seedDictionary.length} entries`,
      payload: { entries: seedDictionary },
    },
    {
      id: 'dl-flashcards-core', kind: 'flashcards' as DownloadKind,
      title: 'Core flashcards', description: `${seedFlashcards().length} cards`,
      payload: { cards: seedFlashcards().map((c) => ({ id: c.id, front: c.front, back: c.back, hint: c.hint })) },
    },
  ];
}

interface OfflineCard { id: string; front: string; back: string; hint?: string }

/**
 * Download manager + offline practice. Downloads are real local copies in
 * SQLite (honest in-memory note on web); flashcard grades are stored as
 * completions and queued for sync. Catalog is server-first, labeled seed
 * fallback.
 */
export default function OfflineScreen() {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const t = (key: TranslationKey) => translate(locale, key);
  const downloads = useOfflineStore((s) => s.downloads);
  const completions = useOfflineStore((s) => s.completions);
  const hydrate = useOfflineStore((s) => s.hydrate);
  const addDownload = useOfflineStore((s) => s.addDownload);
  const removeDownload = useOfflineStore((s) => s.removeDownload);
  const enqueueOp = useOfflineStore((s) => s.enqueueOp);

  const [catalog, setCatalog] = useState<CatalogItem[]>(() => seedCatalog());
  const [catalogFromServer, setCatalogFromServer] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [cardIndex, setCardIndex] = useState(0);

  useEffect(() => {
    void hydrate();
    let cancelled = false;
    void fetchCatalog().then((result) => {
      if (!cancelled && result.status === 'ok' && result.data.length > 0) {
        setCatalog(result.data);
        setCatalogFromServer(true);
      }
    });
    return () => { cancelled = true; };
  }, [hydrate]);

  const downloadedIds = useMemo(() => new Set(downloads.map((d) => d.id)), [downloads]);

  const offlineCards: OfflineCard[] = useMemo(() => {
    const cards: OfflineCard[] = [];
    for (const download of downloads) {
      const raw = download.payload.cards;
      if (!Array.isArray(raw)) continue;
      for (const item of raw) {
        if (item && typeof item === 'object') {
          const r = item as Record<string, unknown>;
          if (typeof r.front === 'string' && typeof r.back === 'string') {
            cards.push({
              id: typeof r.id === 'string' ? r.id : r.front,
              front: r.front, back: r.back,
              hint: typeof r.hint === 'string' ? r.hint : undefined,
            });
          }
        }
      }
    }
    return cards;
  }, [downloads]);
  const currentCard = offlineCards[cardIndex % Math.max(1, offlineCards.length)];

  const grade = useCallback(async (gradeValue: number) => {
    if (!currentCard) return;
    await enqueueOp('flashcard.review',
      { cardId: currentCard.id, grade: gradeValue, reviewedAt: new Date().toISOString() },
      { completion: {
        id: `fc-review-${currentCard.id}-${Date.now()}`, kind: 'flashcard',
        payload: { cardId: currentCard.id, grade: gradeValue },
      } });
    setNotice(t('offline.reviewSaved'));
    setRevealed(false);
    setCardIndex((i) => i + 1);
  }, [currentCard, enqueueOp, locale]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Screen title={t('offline.title')} subtitle={t('offline.subtitle')}>
      <SyncStatusCard />
      {notice ? <Card><Body>{notice}</Body></Card> : null}

      <SectionTitle>{t('offline.downloads')}</SectionTitle>
      <Muted>{catalogFromServer ? t('offline.catalogServer') : t('offline.catalogNote')}</Muted>
      {catalog.map((item) => {
        const isDownloaded = downloadedIds.has(item.id);
        return (
          <Card key={item.id}>
            <CardTitle>{item.title}</CardTitle>
            <Muted>{[t(`offline.kind.${item.kind}` as TranslationKey), item.description]
              .filter(Boolean).join(' · ')}</Muted>
            {isDownloaded ? (
              <View style={styles.row}>
                <Body>{t('offline.downloaded')}</Body>
                <Button label={t('offline.removeDownload')} variant="ghost"
                  onPress={() => { void removeDownload(item.id); }} />
              </View>
            ) : (
              <Button label={t('offline.download')} variant="secondary"
                onPress={() => { void addDownload(catalogToDownload(item)); }} />
            )}
          </Card>
        );
      })}

      <SectionTitle>{t('offline.downloadedItems')}</SectionTitle>
      {downloads.length === 0 ? (
        <StateView state="empty" message={t('offline.noDownloads')} />
      ) : downloads.map((download) => (
        <Card key={download.id}>
          <CardTitle>{download.title}</CardTitle>
          <Muted>{`${t(`offline.kind.${download.kind}` as TranslationKey)} · ${new Date(download.downloadedAt).toLocaleDateString()}`}</Muted>
          <Button label={t('offline.removeDownload')} variant="ghost"
            onPress={() => { void removeDownload(download.id); }} />
        </Card>
      ))}

      <SectionTitle>{t('offline.review')}</SectionTitle>
      <Muted>{t('offline.reviewNote')}</Muted>
      {currentCard ? (
        <Card>
          <Text style={[styles.cardFront, { color: theme.text }]}>{currentCard.front}</Text>
          {revealed ? (
            <>
              <Body>{currentCard.back}</Body>
              {currentCard.hint ? <Muted>{currentCard.hint}</Muted> : null}
              <View style={styles.row}>
                <Button label={t('offline.gradeAgain')} variant="secondary"
                  onPress={() => { void grade(1); }} />
                <Button label={t('offline.gradeGood')} variant="secondary"
                  onPress={() => { void grade(4); }} />
                <Button label={t('offline.gradeEasy')} variant="secondary"
                  onPress={() => { void grade(5); }} />
              </View>
            </>
          ) : (
            <Button label={t('offline.showAnswer')} onPress={() => setRevealed(true)} />
          )}
        </Card>
      ) : (
        <StateView state="empty" message={t('offline.noCards')} />
      )}
      {completions.length > 0 ? (
        <Muted>{`${completions.length}`}</Muted>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap', alignItems: 'center' },
  cardFront: { fontSize: typography.sizes.display, fontWeight: '700', textAlign: 'center' },
});
