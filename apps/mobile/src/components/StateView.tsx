import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@lingora/design-tokens';
import { useTheme } from '../theme/useTheme';
import { useAppStore } from '../store/useAppStore';
import { translate } from '../i18n';
import { Button } from './Button';
import { Card } from './Card';

export type ViewState = 'loading' | 'empty' | 'error' | 'offline' | 'skeleton';

/**
 * Shared non-content states so every screen handles loading / empty /
 * error / offline the same way instead of rendering blank space.
 */
export function StateView({ state, message, onRetry }: {
  state: ViewState; message?: string; onRetry?: () => void;
}) {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const t = (key: Parameters<typeof translate>[1]) => translate(locale, key);

  if (state === 'skeleton') {
    return (
      <Card accessibilityLabel={t('common.loading')}>
        {[0.9, 0.65, 0.4].map((w, i) => (
          <View key={i} style={[styles.skeletonLine, { backgroundColor: theme.border, width: `${w * 100}%` }]} />
        ))}
      </Card>
    );
  }

  const defaultMessage =
    state === 'loading' ? t('common.loading')
    : state === 'empty' ? t('common.empty')
    : state === 'offline' ? t('common.offline')
    : t('common.error');

  return (
    <Card>
      <View style={styles.center}>
        {state === 'loading' ? <ActivityIndicator color={theme.primary} /> : null}
        <Text
          accessibilityLiveRegion="polite"
          accessibilityRole={state === 'error' ? 'alert' : undefined}
          style={[styles.message, { color: theme.textMuted }]}>
          {message ?? defaultMessage}
        </Text>
        {onRetry && state !== 'loading' ? (
          <Button label={t('common.retry')} variant="secondary" onPress={onRetry} />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.md },
  message: { fontSize: typography.sizes.body, textAlign: 'center' },
  skeletonLine: { height: 14, borderRadius: 7 },
});
