import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { calculateStreak } from '@lingora/shared';
import { spacing, typography } from '@lingora/design-tokens';
import { Button, Card, CardTitle, Muted, ProgressBar, SectionTitle } from '../../components';
import { useTheme } from '../../theme/useTheme';
import { useAppStore } from '../../store/useAppStore';
import { format, translate, type TranslationKey } from '../../i18n';
import {
  localAchievements, localChallenges, localWeeklyGoal, progressApi,
  type Achievement, type GroupChallenge, type LeaderboardEntry, type WeeklyGoal,
} from './progressApi';

/**
 * Gamification surfaces (achievements, weekly goal, challenges,
 * leaderboard). Server data when available; achievements/goal/challenges
 * fall back to labeled local data. Leaderboard is server-only and
 * privacy-aware: unavailable/private shows an explanation, never fake rows.
 */
export function GamificationCards({ variant }: { variant: 'home' | 'profile' | 'practice' | 'full' }) {
  const router = useRouter();
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const xp = useAppStore((s) => s.xp);
  const activeDates = useAppStore((s) => s.activeDates);
  const completedLessonIds = useAppStore((s) => s.completedLessonIds);
  const dailyGoalMinutes = useAppStore((s) => s.dailyGoalMinutes);
  const minutesToday = useAppStore((s) => s.minutesToday);
  const t = (key: TranslationKey) => translate(locale, key);

  const streak = calculateStreak(activeDates, new Date().toISOString().slice(0, 10));
  const [achievements, setAchievements] = useState<Achievement[]>(() =>
    localAchievements({ xp, streak, completedLessons: completedLessonIds.length }));
  const [weeklyGoal, setWeeklyGoal] = useState<WeeklyGoal>(() =>
    localWeeklyGoal(dailyGoalMinutes, minutesToday));
  const [challenges, setChallenges] = useState<GroupChallenge[]>(() => localChallenges());
  const [challengesLocal, setChallengesLocal] = useState(true);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [a, g, c, l] = await Promise.all([
        progressApi.achievements(), progressApi.weeklyGoal(),
        progressApi.challenges(), progressApi.leaderboard(),
      ]);
      if (cancelled) return;
      if (a.status === 'ok' && a.data.length > 0) setAchievements(a.data);
      if (g.status === 'ok' && g.data) setWeeklyGoal(g.data);
      if (c.status === 'ok' && c.data.length > 0) { setChallenges(c.data); setChallengesLocal(false); }
      if (l.status === 'ok') setLeaderboard(l.data);
    })();
    return () => { cancelled = true; };
    // Local snapshot inputs are mount-time fallbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const earned = achievements.filter((a) => a.earned);
  const shownAchievements = variant === 'full' ? achievements : achievements.slice(0, 4);
  const shownChallenges = variant === 'full' ? challenges : challenges.slice(0, 2);

  return (
    <>
      <SectionTitle>{t('game.weeklyGoal')}</SectionTitle>
      <Card>
        <Muted>{format(t('game.weeklyGoalLine'), {
          done: weeklyGoal.doneMinutes, target: weeklyGoal.targetMinutes,
        })}</Muted>
        <ProgressBar
          value={weeklyGoal.targetMinutes > 0 ? weeklyGoal.doneMinutes / weeklyGoal.targetMinutes : 0}
          accessibilityLabel={t('game.weeklyGoal')}
        />
        {weeklyGoal.source === 'local' ? <Muted>{t('p4.localFallback')}</Muted> : null}
      </Card>

      <SectionTitle>{t('game.challenges')}</SectionTitle>
      {shownChallenges.length === 0 ? (
        <Card><Muted>{t('game.noChallenges')}</Muted></Card>
      ) : shownChallenges.map((challenge, i) => (
        <Card key={challenge.id}>
          <Text style={{ color: theme.textMuted, textAlign: 'auto', fontSize: typography.sizes.caption }}>
            {i === 0 ? t('game.dailyChallenge') : t('game.weeklyChallenge')}
            {challenge.days ? ` · ${challenge.days}` : ''}
          </Text>
          <CardTitle>{challenge.title}</CardTitle>
          {challenge.description ? <Muted>{challenge.description}</Muted> : null}
          {challenge.target ? (
            <ProgressBar value={(challenge.progress ?? 0) / challenge.target} accessibilityLabel={challenge.title} />
          ) : null}
        </Card>
      ))}
      {challengesLocal && shownChallenges.length > 0 ? <Muted>{t('p4.localFallback')}</Muted> : null}

      <SectionTitle>{`${t('game.achievements')} · ${earned.length}/${achievements.length}`}</SectionTitle>
      {achievements.length === 0 ? (
        <Card><Muted>{t('game.noAchievements')}</Muted></Card>
      ) : (
        <Card>
          {shownAchievements.map((a) => (
            <View key={a.id} style={styles.row}>
              <Text style={{ color: a.earned ? theme.primary : theme.textMuted, fontSize: typography.sizes.subtitle }}>
                {a.earned ? '★' : '☆'}
              </Text>
              <View style={styles.flex}>
                <Text style={{ color: theme.text, fontWeight: '600', textAlign: 'auto' }}>{a.title}</Text>
                {a.description ? <Muted>{a.description}</Muted> : null}
                {!a.earned && a.target ? (
                  <Muted>{format(t('game.progressOf'), { current: a.progress ?? 0, target: a.target })}</Muted>
                ) : null}
              </View>
              <Muted>{a.earned ? t('game.earned') : t('game.locked')}</Muted>
            </View>
          ))}
          {achievements[0]?.source === 'local' ? <Muted>{t('p4.localFallback')}</Muted> : null}
        </Card>
      )}

      {(variant === 'full' || variant === 'profile') && (
        <>
          <SectionTitle>{t('game.leaderboard')}</SectionTitle>
          {leaderboard && leaderboard.length > 0 ? (
            <Card>
              {leaderboard.slice(0, variant === 'full' ? 20 : 5).map((entry) => (
                <View key={entry.userId} style={styles.row}>
                  <Text style={{ color: theme.textMuted, minWidth: 32 }}>{entry.rank ?? '—'}</Text>
                  <Text style={[styles.flex, { color: theme.text, textAlign: 'auto', fontWeight: entry.isMe ? '700' : '400' }]}>
                    {entry.displayName}{entry.isMe ? ` (${t('community.you')})` : ''}
                  </Text>
                  <Muted>{format(t('community.xp'), { xp: entry.xp })}</Muted>
                </View>
              ))}
            </Card>
          ) : (
            <Card><Muted>{t('game.leaderboardPrivate')}</Muted></Card>
          )}
        </>
      )}

      {variant !== 'full' ? (
        <Button
          label={t('game.entry')} variant="secondary"
          onPress={() => router.push('/achievements' as never)}
        />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  flex: { flex: 1 },
});
