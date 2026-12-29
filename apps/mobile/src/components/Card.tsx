import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import { radius, spacing } from '@lingora/design-tokens';
import { useTheme } from '../theme/useTheme';
import { minTouchTarget } from '../theme/tokens';

export function Card({ children, onPress, style, accessibilityLabel }: {
  children: ReactNode;
  onPress?: () => void;
  style?: ViewStyle;
  accessibilityLabel?: string;
}) {
  const { theme } = useTheme();
  const cardStyle: ViewStyle = {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    ...style,
  };
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={({ pressed }) => [styles.card, cardStyle, pressed && styles.pressed]}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={[styles.card, cardStyle]}>{children}</View>;
}

const styles = StyleSheet.create({
  // radius.lg outer; inner elements use radius.md (nested-radius rule).
  card: { borderWidth: 1, borderRadius: radius.lg, padding: spacing.md, gap: spacing.sm, minHeight: minTouchTarget },
  pressed: { opacity: 0.85 },
});
