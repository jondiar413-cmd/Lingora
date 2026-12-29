import { useState } from 'react';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { PLANS, hasEntitlement, planById, withinQuota } from '@lingora/shared';
import { spacing, typography } from '@lingora/design-tokens';
import { Button, Card, Screen } from '../../src/components';
import { useTheme } from '../../src/theme/useTheme';
import { useAppStore, type ThemeMode } from '../../src/store/useAppStore';
import { applyLayoutDirection, isRTL, translate, type Locale } from '../../src/i18n';
import { GamificationCards } from '../../src/features/progress/GamificationCards';
import { SyncStatusCard } from '../../src/features/offline/SyncStatusCard';
import { useAuthStore } from '../../src/store/useAuthStore';
import { st } from '../../src/i18n/studioStrings';

const FEATURE_LABELS: Record<string, string> = {
  'core-courses': 'Core courses (A1–B1)',
  'dictionary-basic': 'Basic dictionary',
  'dictionary-advanced': 'Advanced dictionary',
  'daily-goals': 'Daily goals & streaks',
  'exam-simulations': 'Exam simulations',
  'offline-downloads': 'Offline downloads',
  'ai-voice': 'AI voice practice',
  'pronunciation-analysis': 'Pronunciation analysis',
};
const ALL_FEATURES = Array.from(new Set(PLANS.flatMap((p) => p.features)));
const THEME_MODES: ThemeMode[] = ['system', 'light', 'dark'];
const LOCALES: { id: Locale; label: string }[] = [
  { id: 'en', label: 'English (LTR)' },
  { id: 'fa', label: 'فارسی (RTL)' },
];

export default function ProfileScreen() {
  const router = useRouter();
  const { theme, themeMode, setThemeMode } = useTheme();
  const authStatus = useAuthStore((s) => s.status);
  const authUser = useAuthStore((s) => s.user);
  const signOut = useAuthStore((s) => s.signOut);
  const placementLevel = useAppStore((s) => s.placementLevel);
  const locale = useAppStore((s) => s.locale);
  const setLocale = useAppStore((s) => s.setLocale);
  const plan = useAppStore((s) => s.plan);
  const xp = useAppStore((s) => s.xp);
  const [restartNote, setRestartNote] = useState<string | null>(null);
  const currentPlan = planById(plan);

  const changeLocale = (next: Locale) => {
    setLocale(next);
    const needsRestart = applyLayoutDirection(next);
    setRestartNote(
      needsRestart
        ? 'Language saved. Restart the app to fully mirror the layout (RTL/LTR); text direction updates immediately.'
        : null,
    );
  };

  return (
    <Screen title="Profile" subtitle="Account, plan, appearance, and language">
      <Card>
        <Text style={[styles.cardTitle, { color: theme.text }]}>Account</Text>
        {authStatus === 'signedIn' ? (
          <>
            <Text style={{ color: theme.text, textAlign: 'auto' }}>
              {authUser?.displayName ?? authUser?.email ?? 'Signed in'}
              {authUser?.email && authUser?.displayName ? ` · ${authUser.email}` : ''}
              {authUser?.role ? ` · ${authUser.role}` : ''}
            </Text>
            <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
              Session is stored securely on this device (SecureStore).
            </Text>
            <Button label="Sign out" variant="secondary" onPress={() => { void signOut(); }} />
          </>
        ) : (
          <>
            <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
              You are browsing as a guest. Sign in to sync progress, save
              dictionary words, and complete lessons on your account.
            </Text>
            <View style={styles.row}>
              <Button label="Sign in" onPress={() => router.push('/auth/login')} />
              <Button label="Create account" variant="secondary" onPress={() => router.push('/auth/register')} />
            </View>
          </>
        )}
        <Button
          label={placementLevel ? `Placement level: ${placementLevel} — change` : 'Find your level (placement)'}
          variant="ghost"
          onPress={() => router.push('/placement')}
        />
      </Card>

      <Card>
        <Text style={[styles.cardTitle, { color: theme.text }]}>
          {currentPlan.name} plan · {xp} XP
        </Text>
        <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
          Entitlements below are computed locally with hasEntitlement/withinQuota
          from @lingora/shared. Plan, trial, restore and transactions live on
          the Premium screen; if billing is unconfigured there, nothing is charged.
        </Text>
        {ALL_FEATURES.map((feature) => {
          const included = hasEntitlement(plan, feature);
          return (
            <Text key={feature} style={{ color: included ? theme.text : theme.textMuted, textAlign: 'auto' }}>
              {included ? '✓' : '—'} {FEATURE_LABELS[feature] ?? feature}
              {included ? '' : ' (Premium)'}
            </Text>
          );
        })}
        <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
          AI messages today: 0 used · quota {currentPlan.limits.aiMessagesPerDay}/day ·{' '}
          {withinQuota(plan, 'aiMessagesPerDay', 0) ? 'within quota' : 'quota reached'}
        </Text>
        <Button label={translate(locale, 'paywall.entry')}
          onPress={() => router.push('/paywall' as never)} />
        <Button label={translate(locale, 'offline.entry')} variant="secondary"
          onPress={() => router.push('/offline' as never)} />
        <Button label={st(locale, 'studio.entry')} variant="secondary"
          onPress={() => router.push('/studio' as never)} />
        <Button label={st(locale, 'notif.entry')} variant="secondary"
          onPress={() => router.push('/notifications' as never)} />
      </Card>

      <SyncStatusCard compact />
      <GamificationCards variant="profile" />

      <Text style={[styles.section, { color: theme.text }]}>Theme</Text>
      <View style={styles.row}>
        {THEME_MODES.map((mode) => (
          <Button
            key={mode}
            label={mode}
            variant={mode === themeMode ? 'primary' : 'secondary'}
            onPress={() => setThemeMode(mode)}
          />
        ))}
      </View>

      <Text style={[styles.section, { color: theme.text }]}>Language / زبان</Text>
      <View style={styles.row}>
        {LOCALES.map(({ id, label }) => (
          <Button
            key={id}
            label={label}
            variant={id === locale ? 'primary' : 'secondary'}
            onPress={() => changeLocale(id)}
          />
        ))}
      </View>
      <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>
        Current direction: {isRTL(locale) ? 'RTL' : 'LTR'}. Layouts use logical
        start/end properties, so they mirror correctly in both directions.
      </Text>
      {restartNote ? (
        <Card>
          <Text style={{ color: theme.text, textAlign: 'auto' }}>{restartNote}</Text>
        </Card>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  cardTitle: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
});
