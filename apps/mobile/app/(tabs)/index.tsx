import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { calculateStreak } from '@lingora/shared';
import { palette, spacing, typography } from '@lingora/design-tokens';
import { Button, Card, ProgressBar, Screen, StateView } from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAppStore, type Skill } from '../../src/store/useAppStore';
import { allSeedLessons } from '../../src/data/seed';
import { translate } from '../../src/i18n';
import { useIsOnline } from '../../src/lib/api';
import { useAuthStore } from '../../src/store/useAuthStore';
import { GamificationCards } from '../../src/features/progress/GamificationCards';
import { SyncStatusCard } from '../../src/features/offline/SyncStatusCard';
import { DashboardCards } from '../../src/features/analytics/DashboardCards';
import { st } from '../../src/i18n/studioStrings';

export default function HomeScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const activeDates = useAppStore((s) => s.activeDates);
  const dailyGoalMinutes = useAppStore((s) => s.dailyGoalMinutes);
  const minutesToday = useAppStore((s) => s.minutesToday);
  const xp = useAppStore((s) => s.xp);
  const skillProgress = useAppStore((s) => s.skillProgress);
  const completedLessonIds = useAppStore((s) => s.completedLessonIds);
  const online = useIsOnline();
  const authStatus = useAuthStore((s) => s.status);
  const authUser = useAuthStore((s) => s.user);
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key);

  const today = new Date().toISOString().slice(0, 10);
  const streak = calculateStreak(activeDates, today);
  const goalProgress = dailyGoalMinutes > 0 ? minutesToday / dailyGoalMinutes : 0;
  const nextLesson = allSeedLessons.find((l) => !completedLessonIds.includes(l.id));

  return (
    <Screen title="LINGORA" subtitle={t('home.title')}>
      {online === false ? <StateView state="offline" /> : null}

      <Card>
        <View style={styles.row}>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: palette.warning }]}>{streak}</Text>
            <Text style={[styles.statLabel, { color: theme.textMuted }]}>{t('home.streak')}</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: theme.primary }]}>{xp}</Text>
            <Text style={[styles.statLabel, { color: theme.textMuted }]}>XP</Text>
          </View>
          <View style={styles.stat}>
            <Text style={[styles.statValue, { color: theme.primary }]}>
              {minutesToday}/{dailyGoalMinutes}
            </Text>
            <Text style={[styles.statLabel, { color: theme.textMuted }]}>min</Text>
          </View>
        </View>
        <Text style={[styles.label, { color: theme.text }]}>{t('home.dailyGoal')}</Text>
        <ProgressBar value={goalProgress} accessibilityLabel={t('home.dailyGoal')} />
      </Card>

      <Text style={[styles.section, { color: theme.text }]}>{t('home.nextLesson')}</Text>
      {nextLesson ? (
        <Card
          onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: nextLesson.id } })}
          accessibilityLabel={nextLesson.title}
        >
          <Text style={[styles.cardTitle, { color: theme.text }]}>{nextLesson.title}</Text>
          <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
            {nextLesson.level} · {nextLesson.skill} · {nextLesson.minutes} min
          </Text>
          <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{nextLesson.objective}</Text>
          <Button
            label={t('home.continue')}
            onPress={() => router.push({ pathname: '/lesson/[id]', params: { id: nextLesson.id } })}
          />
        </Card>
      ) : (
        <StateView state="empty" message="All seed lessons completed. New CMS lessons will appear here." />
      )}

      <Text style={[styles.section, { color: theme.text }]}>{t('home.skills')}</Text>
      <Card>
        {(Object.entries(skillProgress) as [Skill, number][]).map(([skill, value]) => (
          <View key={skill} style={styles.skillRow}>
            <Text style={[styles.skillName, { color: theme.text }]}>{skill}</Text>
            <View style={styles.skillBar}>
              <ProgressBar value={value} accessibilityLabel={skill} />
            </View>
            <Text style={{ color: theme.textMuted }}>{Math.round(value * 100)}%</Text>
          </View>
        ))}
      </Card>

      <View style={styles.row}>
        <Button label={t('home.dictionary')} variant="secondary" onPress={() => router.push('/dictionary')} />
        <Button label={t('home.tutors')} variant="secondary" onPress={() => router.push('/tutors')} />
        <Button label="Find your level" variant="secondary" onPress={() => router.push('/placement')} />
        <Button label={t('exams.entry')} variant="secondary" onPress={() => router.push('/exams' as never)} />
        <Button label={t('offline.entry')} variant="secondary" onPress={() => router.push('/offline' as never)} />
        <Button label={st(locale, 'studio.entry')} variant="secondary" onPress={() => router.push('/studio' as never)} />
        <Button label={st(locale, 'notif.entry')} variant="secondary" onPress={() => router.push('/notifications' as never)} />
        {authStatus === 'signedIn' ? (
          <Button
            label={authUser?.email ? `Account · ${authUser.email}` : 'Account'}
            variant="ghost"
            onPress={() => router.push('/(tabs)/profile')}
          />
        ) : (
          <Button label="Sign in" variant="ghost" onPress={() => router.push('/auth/login')} />
        )}
      </View>
      <SyncStatusCard compact />
      <DashboardCards />
      <GamificationCards variant="home" />
      <Text style={{ color: theme.textMuted, textAlign: 'auto', fontSize: typography.sizes.caption }}>
        {t('common.seedNote')}
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.md, flexWrap: 'wrap' },
  stat: { flex: 1, alignItems: 'center', gap: spacing.xs },
  statValue: { fontSize: typography.sizes.title, fontWeight: '700' },
  statLabel: { fontSize: typography.sizes.caption, textAlign: 'center' },
  label: { fontSize: typography.sizes.body, fontWeight: '600', textAlign: 'auto' },
  section: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  cardTitle: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  skillRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  skillName: { width: 84, textAlign: 'auto', textTransform: 'capitalize' },
  skillBar: { flex: 1 },
});
