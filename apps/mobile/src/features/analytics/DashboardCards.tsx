import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@lingora/design-tokens';
import { Card, CardTitle, Muted, ProgressBar, SectionTitle } from '../../components';
import { useTheme } from '../../theme/useTheme';
import { useAppStore } from '../../store/useAppStore';
import { st, stf } from '../../i18n/studioStrings';
import {
  analyticsApi, localAnalytics, type ProgressAnalytics,
} from './analyticsApi';
import { ActivityHeatmap, BarChart, TrendChart } from './Charts';

/**
 * Home dashboard analytics: server data from /analytics/progress when
 * available; otherwise a clearly-labeled local view built from on-device
 * values. Empty server data shows an empty state, not fake charts.
 */
export function DashboardCards() {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const xp = useAppStore((s) => s.xp);
  const minutesToday = useAppStore((s) => s.minutesToday);
  const activeDates = useAppStore((s) => s.activeDates);
  const skillProgress = useAppStore((s) => s.skillProgress);
  const completedLessonIds = useAppStore((s) => s.completedLessonIds);

  const [data, setData] = useState<ProgressAnalytics | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await analyticsApi.progress(30);
      if (cancelled) return;
      if (result.status === 'ok' && result.data) setData(result.data);
      setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, []);

  const shown = data ?? localAnalytics({
    xp, minutesToday, activeDates, skillProgress,
    completedLessons: completedLessonIds.length,
  });
  const serverEmpty = data !== null && data.totals.xp === 0
    && data.skillTrends.length === 0 && data.history.length === 0;

  return (
    <>
      <SectionTitle>{st(locale, 'dash.title')}</SectionTitle>
      <Card>
        <Muted>{stf(locale, 'dash.lastDays', { days: shown.rangeDays })}</Muted>
        {loaded && !data ? <Muted>{st(locale, 'dash.localNote')}</Muted> : null}
        {serverEmpty ? <Muted>{st(locale, 'dash.noData')}</Muted> : null}
        <View style={styles.row}>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: theme.primary }]}>{shown.totals.xp}</Text>
            <Muted>{st(locale, 'dash.xp')}</Muted>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: theme.primary }]}>{shown.totals.minutes}</Text>
            <Muted>{st(locale, 'dash.minutes')}</Muted>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: theme.primary }]}>{shown.totals.activeDays}</Text>
            <Muted>{st(locale, 'dash.activeDays')}</Muted>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: theme.primary }]}>
              {shown.wordsLearned.total}
            </Text>
            <Muted>{st(locale, 'dash.wordsLearned')}</Muted>
          </View>
        </View>
        <CardTitle>{st(locale, 'dash.activity')}</CardTitle>
        <ActivityHeatmap
          days={shown.activityHeatmap}
          accessibilityLabel={st(locale, 'dash.activity')}
        />
      </Card>

      <Card>
        <CardTitle>{st(locale, 'dash.skillTrends')}</CardTitle>
        {shown.skillTrends.length === 0 ? (
          <Muted>{st(locale, 'dash.noData')}</Muted>
        ) : shown.skillTrends.map((s) => (
          <View key={s.skill} style={styles.skill}>
            <View style={styles.rowBetween}>
              <Text style={{ color: theme.text, fontWeight: '600', textAlign: 'auto', textTransform: 'capitalize' }}>
                {s.skill}{s.level ? ` · ${s.level}` : ''}
              </Text>
              {s.mastery !== null ? (
                <Muted>{stf(locale, 'dash.mastery', { percent: Math.round(s.mastery * 100) })}</Muted>
              ) : null}
            </View>
            {s.mastery !== null ? (
              <ProgressBar value={s.mastery} accessibilityLabel={s.skill} />
            ) : null}
            <TrendChart points={s.points} accessibilityLabel={`${s.skill} ${st(locale, 'dash.skillTrends')}`} />
          </View>
        ))}
      </Card>

      {shown.wordsLearned.byDay.length > 0 ? (
        <Card>
          <CardTitle>{st(locale, 'dash.wordsLearned')}</CardTitle>
          <Muted>{stf(locale, 'dash.cumulativeWords', { count: shown.wordsLearned.total })}</Muted>
          <BarChart
            accessibilityLabel={st(locale, 'dash.wordsLearned')}
            data={shown.wordsLearned.byDay
              .filter((_, i, arr) => i % Math.ceil(arr.length / 7 || 1) === 0 || i === arr.length - 1)
              .map((d) => ({ label: d.date.slice(5), value: d.cumulative }))}
          />
        </Card>
      ) : null}

      {shown.history.length > 0 ? (
        <Card>
          <CardTitle>{st(locale, 'dash.history')}</CardTitle>
          {shown.history.slice(0, 8).map((h) => (
            <View key={h.id} style={styles.rowBetween}>
              <Text style={{ color: theme.text, textAlign: 'auto', flex: 1 }}>
                {h.title ?? (h.kind === 'exam'
                  ? st(locale, 'dash.kindExam') : st(locale, 'dash.kindAttempt'))}
                {h.skill ? ` · ${h.skill}` : ''}
              </Text>
              <Muted>
                {`${h.date.slice(0, 10)}${h.scorePercent !== undefined ? ` · ${h.scorePercent}%` : ''}`}
              </Muted>
            </View>
          ))}
        </Card>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md, flexWrap: 'wrap' },
  rowBetween: {
    flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', gap: spacing.sm, minHeight: 32,
  },
  stat: { flex: 1, minWidth: 64, alignItems: 'center', gap: spacing.xs },
  statValue: { fontSize: typography.sizes.subtitle, fontWeight: '700' },
  skill: { gap: spacing.xs },
});
