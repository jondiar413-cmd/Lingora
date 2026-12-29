import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@lingora/design-tokens';
import { useTheme } from '../theme/useTheme';

/** Scrollable themed screen shell. Logical padding keeps RTL mirroring correct. */
export function Screen({ title, subtitle, children }: {
  title?: string; subtitle?: string; children: ReactNode;
}) {
  const { theme } = useTheme();
  return (
    <ScrollView
      style={{ backgroundColor: theme.background }}
      contentContainerStyle={styles.content}
    >
      {title ? (
        <Text accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{title}</Text>
      ) : null}
      {subtitle ? (
        <Text style={[styles.subtitle, { color: theme.textMuted }]}>{subtitle}</Text>
      ) : null}
      <View style={styles.body}>{children}</View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: spacing.md, paddingVertical: spacing.lg, gap: spacing.md },
  title: { fontSize: typography.sizes.title, fontWeight: '700', textAlign: 'auto' },
  subtitle: { fontSize: typography.sizes.body, textAlign: 'auto' },
  body: { gap: spacing.md },
});
