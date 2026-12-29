import { StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { radius, spacing, typography } from '@lingora/design-tokens';
import { useTheme } from '../theme/useTheme';
import { minTouchTarget, semantic } from '../theme/tokens';

/**
 * Labelled text input on design tokens. `textAlign: 'auto'` + logical
 * padding keep it correct in RTL (fa) and LTR (en); email/phone/password
 * fields should pass the matching keyboardType/autoComplete props.
 */
export function TextField({
  label,
  error,
  ...inputProps
}: { label: string; error?: string | null } & TextInputProps) {
  const { theme } = useTheme();
  return (
    <View style={styles.wrap}>
      <Text style={[styles.label, { color: theme.text }]}>{label}</Text>
      <TextInput
        {...inputProps}
        accessibilityLabel={label}
        accessibilityHint={error ?? undefined}
        placeholderTextColor={theme.textMuted}
        style={[
          styles.input,
          {
            color: theme.text,
            borderColor: error ? semantic.danger : theme.border,
            backgroundColor: theme.surface,
          },
        ]}
      />
      {error ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: theme.textMuted }]}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  label: { fontSize: typography.sizes.body, fontWeight: '600', textAlign: 'auto' },
  input: {
    borderWidth: 1,
    borderRadius: radius.md,
    minHeight: minTouchTarget,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.sizes.body,
    textAlign: 'auto',
  },
  error: { fontSize: typography.sizes.caption, textAlign: 'auto' },
});
