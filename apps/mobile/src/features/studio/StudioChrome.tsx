import { Card, Muted } from '../../components';
import { useAppStore } from '../../store/useAppStore';
import { st } from '../../i18n/studioStrings';
import type { UnavailableReason } from '../../lib/apiResult';

/** Honest source banner: server vs on-device copy, with the reason. */
export function SourceBanner({
  source, reason,
}: {
  source: 'server' | 'local' | 'loading';
  reason?: UnavailableReason;
}) {
  const locale = useAppStore((s) => s.locale);
  if (source === 'loading') return null;
  const message = source === 'server'
    ? st(locale, 'studio.server')
    : reason === 'needsAuth'
      ? st(locale, 'studio.needsAuth')
      : st(locale, 'studio.unavailableLocal');
  return (
    <Card>
      <Muted>{message}</Muted>
    </Card>
  );
}
