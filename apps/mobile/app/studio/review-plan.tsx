import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import {
  Button, Card, CardTitle, Muted, Screen, SectionTitle, StateView,
} from '../../src/components';
import { useAppStore } from '../../src/store/useAppStore';
import { st, stf, type StudioKey } from '../../src/i18n/studioStrings';
import type { UnavailableReason } from '../../src/lib/apiResult';
import {
  buildLocalReviewPlan, loadLocalStudio, studioApi, type ReviewPlanItem,
} from '../../src/features/studio/studioApi';
import { SourceBanner } from '../../src/features/studio/StudioChrome';

function bucket(item: ReviewPlanItem, now: Date): 'overdue' | 'today' | 'upcoming' {
  const due = new Date(item.dueAt);
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(startOfToday); endOfToday.setDate(endOfToday.getDate() + 1);
  if (due < startOfToday) return 'overdue';
  if (due < endOfToday) return 'today';
  return 'upcoming';
}

export default function StudioReviewPlanScreen() {
  const router = useRouter();
  const locale = useAppStore((s) => s.locale);
  const [items, setItems] = useState<ReviewPlanItem[]>([]);
  const [source, setSource] = useState<'server' | 'local' | 'loading'>('loading');
  const [reason, setReason] = useState<UnavailableReason | undefined>();

  const load = useCallback(async () => {
    const r = await studioApi.reviewPlan();
    if (r.status === 'ok') {
      setItems(r.data); setSource('server'); setReason(undefined);
      return;
    }
    const { data } = await loadLocalStudio();
    setItems(buildLocalReviewPlan(data.decks));
    setSource('local'); setReason(r.reason);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const now = new Date();
  const groups: { key: 'overdue' | 'today' | 'upcoming'; label: StudioKey }[] = [
    { key: 'overdue', label: 'studio.planOverdue' },
    { key: 'today', label: 'studio.planToday' },
    { key: 'upcoming', label: 'studio.planUpcoming' },
  ];

  return (
    <Screen title={st(locale, 'studio.reviewPlan')} subtitle={st(locale, 'studio.reviewPlanDesc')}>
      <SourceBanner source={source} reason={reason} />
      {source === 'local' ? (
        <Card><Muted>{st(locale, 'studio.planLocal')}</Muted></Card>
      ) : null}
      {source === 'loading' ? <StateView state="loading" /> : null}
      {source !== 'loading' && items.length === 0 ? (
        <StateView state="empty" message={st(locale, 'studio.planEmpty')} />
      ) : null}
      {groups.map((group) => {
        const groupItems = items.filter((i) => bucket(i, now) === group.key);
        if (groupItems.length === 0) return null;
        return (
          <Card key={group.key}>
            <SectionTitle>{st(locale, group.label)}</SectionTitle>
            {groupItems.map((item) => (
              <Card key={item.id}>
                <CardTitle>{item.title || stf(locale, 'studio.cards', { count: item.count ?? 0 })}</CardTitle>
                <Muted>
                  {`${item.kind} · ${stf(locale, 'studio.due', { date: item.dueAt.slice(0, 10) })}${item.estimatedMinutes ? ` · ${stf(locale, 'studio.planMinutes', { minutes: item.estimatedMinutes })}` : ''}`}
                </Muted>
              </Card>
            ))}
          </Card>
        );
      })}
      <Button
        label={st(locale, 'studio.decks')} variant="secondary"
        onPress={() => router.push('/studio/decks' as never)}
      />
    </Screen>
  );
}
