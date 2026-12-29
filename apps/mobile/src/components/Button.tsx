import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';
import { radius, spacing, typography } from '@lingora/design-tokens';
import { useTheme } from '../theme/useTheme';
import { minTouchTarget, semantic } from '../theme/tokens';

/**
 * Button with explicit states: default / pressed / disabled / loading.
 * Primary uses semantic.primaryAction (electricPurple + white, ≥4.5:1 in
 * both themes). Minimum 44pt touch target. Screens should expose at most
 * one primary CTA; everything else is secondary/ghost.
 */
export function Button({ label, onPress, variant = 'primary', disabled = false, loading = false }: {
  label: string;
  onPress?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
}) {
  const { theme } = useTheme();
  const isDisabled = disabled || loading;
  const backgroundColor =
    variant === 'primary' ? semantic.primaryAction
    : variant === 'secondary' ? theme.surface
    : 'transparent';
  const color = variant === 'primary' ? semantic.onPrimaryAction : theme.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor, borderColor: variant === 'primary' ? semantic.primaryAction : theme.border },
        pressed && !isDisabled && styles.pressed,
        isDisabled && styles.disabled,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={color} size="small" />
      ) : (
        <Text style={[styles.label, { color }]}>{label}</Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    borderWidth: 1, borderRadius: radius.pill, minHeight: minTouchTarget, minWidth: minTouchTarget,
    paddingVertical: spacing.sm, paddingHorizontal: spacing.md,
    alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start',
  },
  label: { fontSize: typography.sizes.body, fontWeight: '600', textAlign: 'auto' },
  pressed: { opacity: 0.85 },
  disabled: { opacity: 0.45 },
});
