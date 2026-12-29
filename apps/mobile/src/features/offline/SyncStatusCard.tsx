import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { spacing } from '@lingora/design-tokens';
import { Body, Button, Card, CardTitle, Muted } from '../../components';
import { useAppStore } from '../../store/useAppStore';
import { useIsOnline } from '../../lib/api';
import { format, translate, type TranslationKey } from '../../i18n';
import { summarize } from './queue';
import { useOfflineStore } from './useOfflineStore';

/** Connectivity + outbound queue status with sync/retry actions. */
export function SyncStatusCard({ compact = false }: { compact?: boolean }) {
  const locale = useAppStore((s) => s.locale);
  const t = (key: TranslationKey) => translate(locale, key);
  const online = useIsOnline();
  const queue = useOfflineStore((s) => s.queue);
  const phase = useOfflineStore((s) => s.phase);
  const persistent = useOfflineStore((s) => s.persistent);
  const hydrated = useOfflineStore((s) => s.hydrated);
  const lastSyncAt = useOfflineStore((s) => s.lastSyncAt);
  const lastErrorReason = useOfflineStore((s) => s.lastErrorReason);
  const hydrate = useOfflineStore((s) => s.hydrate);
  const syncNow = useOfflineStore((s) => s.syncNow);
  const retryAll = useOfflineStore((s) => s.retryAll);

  useEffect(() => { void hydrate(); }, [hydrate]);
  // Auto-sync when connectivity returns and work is waiting.
  useEffect(() => {
    if (online === true && hydrated && queue.length > 0 && phase === 'idle') {
      void syncNow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, hydrated]);

  const summary = summarize(queue);
  const waiting = summary.pending + summary.failed;

  return (
    <Card>
      <CardTitle>{t('offline.syncStatus')}</CardTitle>
      <Body>{online === false ? t('offline.offlineNow') : t('offline.online')}</Body>
      {waiting > 0 ? (
        <Muted>{format(t('offline.pending'), { count: waiting })}</Muted>
      ) : summary.dead === 0 ? (
        <Muted>{t('offline.allSynced')}</Muted>
      ) : null}
      {summary.dead > 0 ? (
        <Muted>{format(t('offline.failedOps'), { count: summary.dead })}</Muted>
      ) : null}
      {phase === 'unavailable' ? (
        <Muted>{lastErrorReason === 'needsAuth' ? t('p4.needsAuth') : t('offline.syncUnavailable')}</Muted>
      ) : null}
      {phase === 'error' ? <Muted>{t('p4.offline')}</Muted> : null}
      {!compact ? (
        <>
          <Muted>
            {lastSyncAt
              ? format(t('offline.lastSync'), { time: new Date(lastSyncAt).toLocaleString() })
              : t('offline.neverSynced')}
          </Muted>
          <Muted>{persistent ? t('offline.storageSqlite') : t('offline.storageMemory')}</Muted>
        </>
      ) : null}
      <View style={styles.row}>
        <Button
          label={phase === 'syncing' ? t('offline.syncing') : t('offline.syncNow')}
          variant="secondary"
          loading={phase === 'syncing'}
          disabled={online === false}
          onPress={() => { void syncNow(); }}
        />
        {summary.failed + summary.dead > 0 ? (
          <Button
            label={t('offline.retryFailed')} variant="ghost"
            disabled={online === false || phase === 'syncing'}
            onPress={() => { void retryAll(); }}
          />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
});
