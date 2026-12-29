import { StyleSheet, View } from 'react-native';
import { radius } from '@lingora/design-tokens';
import { useTheme } from '../theme/useTheme';

/** value is clamped to 0..1. Fill anchors to the logical start (mirrors in RTL). */
export function ProgressBar({ value, accessibilityLabel }: {
  value: number; accessibilityLabel?: string;
}) {
  const { theme } = useTheme();
  const clamped = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={accessibilityLabel}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      style={[styles.track, { backgroundColor: theme.border }]}
    >
      <View
        style={[
          styles.fill,
          { backgroundColor: theme.accent, width: `${clamped * 100}%`, start: 0 },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden' },
  fill: { position: 'absolute', top: 0, bottom: 0, borderRadius: radius.pill },
});
