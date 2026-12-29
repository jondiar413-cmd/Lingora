import { StyleSheet, Text, View } from 'react-native';
import { radius, spacing, typography } from '@lingora/design-tokens';
import { useTheme } from '../../theme/useTheme';
import type { ActivityDay } from './analyticsApi';

/**
 * Dependency-free, accessible charts built from Views (no chart library).
 * Every chart carries a text accessibility label summarising the data, and
 * bars/cells are decorative (importantForAccessibility="no") so screen
 * readers get the summary, not dozens of empty nodes. Layout uses logical
 * row direction, so it mirrors in RTL; values are always also shown as text.
 */

export function BarChart({
  data, accessibilityLabel, formatValue,
}: {
  data: { label: string; value: number }[];
  accessibilityLabel: string;
  formatValue?: (value: number) => string;
}) {
  const { theme } = useTheme();
  const max = Math.max(1, ...data.map((d) => d.value));
  const summary = data.map((d) => `${d.label}: ${formatValue ? formatValue(d.value) : d.value}`)
    .join(', ');
  return (
    <View accessible accessibilityLabel={`${accessibilityLabel}. ${summary}`}>
      <View style={styles.bars} importantForAccessibility="no-hide-descendants">
        {data.map((d) => (
          <View key={d.label} style={styles.barCol}>
            <Text style={[styles.barValue, { color: theme.textMuted }]}>
              {formatValue ? formatValue(d.value) : d.value}
            </Text>
            <View style={[styles.barTrack, { backgroundColor: theme.border }]}>
              <View style={[styles.barFill, {
                backgroundColor: theme.primary,
                height: `${Math.max(2, (d.value / max) * 100)}%`,
              }]} />
            </View>
            <Text style={[styles.barLabel, { color: theme.textMuted }]} numberOfLines={1}>
              {d.label}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const HEAT_OPACITY = [0.12, 0.35, 0.55, 0.8, 1] as const;

export function ActivityHeatmap({
  days, accessibilityLabel,
}: {
  days: ActivityDay[];
  accessibilityLabel: string;
}) {
  const { theme } = useTheme();
  const active = days.filter((d) => d.intensity > 0);
  const summary = active.length === 0
    ? 'no active days'
    : active.map((d) => `${d.date}: ${d.xp} XP, ${d.minutes} min`).join(', ');
  return (
    <View accessible accessibilityLabel={`${accessibilityLabel}. ${summary}`}>
      <View style={styles.heat} importantForAccessibility="no-hide-descendants">
        {days.map((d) => (
          <View
            key={d.date}
            style={[styles.heatCell, {
              backgroundColor: d.intensity === 0 ? theme.border : theme.primary,
              opacity: HEAT_OPACITY[Math.max(0, Math.min(4, Math.round(d.intensity)))] ?? 0.12,
            }]}
          />
        ))}
      </View>
      {days.length > 0 ? (
        <View style={styles.heatAxis}>
          <Text style={{ color: theme.textMuted, fontSize: typography.sizes.caption }}>
            {days[0]?.date}
          </Text>
          <Text style={{ color: theme.textMuted, fontSize: typography.sizes.caption }}>
            {days[days.length - 1]?.date}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

/** Tiny trend line as dots+columns for a 0..100 series (score percent). */
export function TrendChart({
  points, accessibilityLabel,
}: {
  points: { date: string; scorePercent: number }[];
  accessibilityLabel: string;
}) {
  const { theme } = useTheme();
  if (points.length === 0) return null;
  const summary = points.map((p) => `${p.date}: ${p.scorePercent}%`).join(', ');
  return (
    <View accessible accessibilityLabel={`${accessibilityLabel}. ${summary}`}>
      <View style={styles.trend} importantForAccessibility="no-hide-descendants">
        {points.map((p) => (
          <View key={p.date} style={styles.trendCol}>
            <View style={[styles.trendTrack, { backgroundColor: theme.border }]}>
              <View style={[styles.trendFill, {
                backgroundColor: theme.accent,
                height: `${Math.max(2, Math.min(100, p.scorePercent))}%`,
              }]} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bars: { flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-end' },
  barCol: { flex: 1, alignItems: 'center', gap: spacing.xs },
  barTrack: {
    width: '100%', maxWidth: 44, height: 88, borderRadius: radius.sm,
    justifyContent: 'flex-end', overflow: 'hidden',
  },
  barFill: { width: '100%', borderRadius: radius.sm },
  barValue: { fontSize: typography.sizes.caption, fontWeight: '600' },
  barLabel: { fontSize: typography.sizes.caption, textAlign: 'center' },
  heat: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  heatCell: { width: 16, height: 16, borderRadius: 4 },
  heatAxis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs },
  trend: { flexDirection: 'row', gap: 4, alignItems: 'flex-end', height: 56 },
  trendCol: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  trendTrack: { height: '100%', borderRadius: 3, justifyContent: 'flex-end', overflow: 'hidden' },
  trendFill: { width: '100%', borderRadius: 3 },
});
