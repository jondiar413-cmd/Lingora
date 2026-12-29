import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MVP_LEVELS, type CefrLevel } from '@lingora/shared';
import { spacing, typography } from '@lingora/design-tokens';
import { Button, Card, Screen } from '../src/components';
import { useTheme } from '../src/theme/useTheme';
import { useAppStore } from '../src/store/useAppStore';
import { useAuthStore } from '../src/store/useAuthStore';

const LEVEL_HINTS: Partial<Record<CefrLevel, string>> = {
  A1: 'Beginner — greetings, introductions, everyday words.',
  A2: 'Elementary — daily routines, past events, simple plans.',
  B1: 'Intermediate — opinions, experiences, connected speech.',
};

/**
 * Placement *entry* screen. A scored placement test is not connected to
 * the API yet, so this does not invent a result: the learner picks a
 * self-assessed starting level (stored locally, persisted) and can change
 * it any time. When the placement API lands, this screen starts the test.
 */
export default function PlacementScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const placementLevel = useAppStore((s) => s.placementLevel);
  const setPlacementLevel = useAppStore((s) => s.setPlacementLevel);
  const authStatus = useAuthStore((s) => s.status);
  const [selected, setSelected] = useState<CefrLevel | null>(placementLevel);

  const start = () => {
    setPlacementLevel(selected);
    router.replace('/(tabs)/learn');
  };

  return (
    <Screen
      title="Find your level"
      subtitle="Placement test entry — choose where to start (A1–B1)"
    >
      <Card>
        <Text style={[styles.body, { color: theme.text }]}>
          The scored placement test is not connected yet, so we will not
          pretend to measure your level. Pick the description that fits you
          best; you can change level later in Learn.
        </Text>
        {authStatus !== 'signedIn' ? (
          <Text style={[styles.body, { color: theme.textMuted }]}>
            You are browsing as a guest. Sign in to sync progress across devices.
          </Text>
        ) : null}
      </Card>

      {MVP_LEVELS.map((level) => (
        <Card
          key={level}
          onPress={() => setSelected(level)}
          accessibilityLabel={`Start at ${level}`}
          style={selected === level ? { borderColor: theme.primary, borderWidth: 2 } : undefined}
        >
          <Text style={[styles.level, { color: theme.text }]}>
            {selected === level ? '✓ ' : ''}{level}
          </Text>
          <Text style={[styles.body, { color: theme.textMuted }]}>
            {LEVEL_HINTS[level] ?? ''}
          </Text>
        </Card>
      ))}

      <View style={styles.row}>
        <Button
          label={selected ? `Start learning at ${selected}` : 'Start learning'}
          onPress={start}
        />
        <Button
          label="I don't know — start at A1"
          variant="secondary"
          onPress={() => { setPlacementLevel('A1'); router.replace('/(tabs)/learn'); }}
        />
      </View>
      {authStatus !== 'signedIn' ? (
        <Button label="Sign in first" variant="ghost" onPress={() => router.push('/auth/login')} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  level: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  body: { fontSize: typography.sizes.body, textAlign: 'auto', lineHeight: 24 },
});
