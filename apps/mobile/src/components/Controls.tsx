import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { radius, spacing, typography } from '@lingora/design-tokens';
import { useTheme } from '../theme/useTheme';
import { minTouchTarget } from '../theme/tokens';

/** Section heading used across Phase 4 surfaces. */
export function SectionTitle({ children }: { children: string }) {
  const { theme } = useTheme();
  return (
    <Text accessibilityRole="header" style={[styles.section, { color: theme.text }]}>
      {children}
    </Text>
  );
}

export function Muted({ children }: { children: string }) {
  const { theme } = useTheme();
  return <Text style={{ color: theme.textMuted, textAlign: 'auto' }}>{children}</Text>;
}

export function Body({ children }: { children: string }) {
  const { theme } = useTheme();
  return <Text style={{ color: theme.text, textAlign: 'auto' }}>{children}</Text>;
}

export function CardTitle({ children }: { children: string }) {
  const { theme } = useTheme();
  return <Text style={[styles.cardTitle, { color: theme.text }]}>{children}</Text>;
}

/** Single-select chip row (segmented control). Logical layout mirrors in RTL. */
export function ChipRow<T extends string>({
  options, value, onChange, accessibilityLabel,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  accessibilityLabel?: string;
}) {
  const { theme } = useTheme();
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel}>
      {options.map((opt) => {
        const selected = opt.id === value;
        return (
          <Pressable
            key={opt.id}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={opt.label}
            onPress={() => onChange(opt.id)}
            style={[
              styles.chip,
              {
                borderColor: selected ? theme.primary : theme.border,
                backgroundColor: selected ? theme.background : theme.surface,
              },
            ]}
          >
            <Text style={{ color: theme.text, fontWeight: selected ? '700' : '400', textAlign: 'auto' }}>
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Labelled on/off row for privacy/settings toggles (≥44pt target). */
export function ToggleRow({
  label, description, value, onChange, disabled = false,
}: {
  label: string;
  description?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View style={styles.toggleRow}>
      <View style={styles.toggleText}>
        <Text style={{ color: theme.text, fontWeight: '600', textAlign: 'auto' }}>{label}</Text>
        {description ? (
          <Text style={{ color: theme.textMuted, textAlign: 'auto', fontSize: typography.sizes.caption }}>
            {description}
          </Text>
        ) : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        accessibilityLabel={label}
        accessibilityState={{ checked: value, disabled }}
        trackColor={{ true: theme.primary, false: theme.border }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  cardTitle: { fontSize: typography.sizes.body, fontWeight: '700', textAlign: 'auto' },
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  chip: {
    borderWidth: 1, borderRadius: radius.pill, minHeight: minTouchTarget, minWidth: minTouchTarget, alignItems: 'center',
    paddingHorizontal: spacing.md, paddingVertical: spacing.sm, justifyContent: 'center',
  },
  toggleRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: minTouchTarget,
  },
  toggleText: { flex: 1, gap: spacing.xs },
});
