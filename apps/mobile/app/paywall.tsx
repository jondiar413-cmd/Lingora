import { useCallback, useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';
import { spacing, typography } from '@lingora/design-tokens';
import {
  Body, Button, Card, CardTitle, ChipRow, Muted, Screen, SectionTitle, StateView,
} from '../src/components';
import { useTheme } from '../src/theme/useTheme';
import { useAppStore } from '../src/store/useAppStore';
import { format, translate, type TranslationKey } from '../src/i18n';
import type { ApiResult } from '../src/lib/apiResult';
import {
  localCatalog, subscriptionApi,
  type PlanCatalogItem, type SubscriptionStatus, type Transaction,
} from '../src/features/subscriptions/subscriptionApi';

const FEATURE_LABELS: Record<string, string> = {
  'core-courses': 'Core courses (A1–B1)',
  'dictionary-basic': 'Basic dictionary',
  'dictionary-advanced': 'Advanced dictionary',
  'daily-goals': 'Daily goals & streaks',
  'exam-simulations': 'Exam simulations',
  'offline-downloads': 'Offline downloads',
  'ai-voice': 'AI voice practice',
  'pronunciation-analysis': 'Pronunciation analysis',
};

/**
 * Paywall + subscription profile. Prices/status/transactions come from the
 * server; the local catalog only supplies plan features (labeled). When
 * billing is unconfigured (404/503) upgrade/restore say so plainly and the
 * plan never changes — no fake purchases.
 */
export default function PaywallScreen() {
  const { theme } = useTheme();
  const locale = useAppStore((s) => s.locale);
  const plan = useAppStore((s) => s.plan);
  const setPlan = useAppStore((s) => s.setPlan);
  const t = (key: TranslationKey) => translate(locale, key);

  const [catalog, setCatalog] = useState<PlanCatalogItem[]>(() => localCatalog());
  const [status, setStatus] = useState<ApiResult<SubscriptionStatus> | null>(null);
  const [transactions, setTransactions] = useState<ApiResult<Transaction[]> | null>(null);
  const [interval, setIntervalChoice] = useState<'monthly' | 'yearly'>('monthly');
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [plans, me, tx] = await Promise.all([
      subscriptionApi.plans(), subscriptionApi.me(plan), subscriptionApi.transactions(),
    ]);
    if (plans.status === 'ok' && plans.data.length > 0) setCatalog(plans.data);
    setStatus(me);
    setTransactions(tx);
    if (me.status === 'ok' && (me.data.planId === 'free' || me.data.planId === 'premium')) {
      setPlan(me.data.planId);
    }
  }, [plan, setPlan]);
  useEffect(() => { void load(); }, [load]);

  const upgrade = async () => {
    setBusy('checkout'); setNotice(null);
    const result = await subscriptionApi.checkout('premium', interval);
    setBusy(null);
    if (result.status === 'unavailable') {
      setNotice(result.reason === 'needsAuth' ? t('p4.needsAuth')
        : result.reason === 'offline' ? t('p4.offline')
        : t('paywall.billingNotConfigured'));
      return;
    }
    if (result.data.checkoutUrl) {
      await Linking.openURL(result.data.checkoutUrl).catch(() => undefined);
      setNotice(result.data.message ?? t('paywall.manageNote'));
    } else {
      // Server accepted but gave no checkout: do not pretend a purchase happened.
      setNotice(result.data.message ?? t('paywall.billingNotConfigured'));
      void load();
    }
  };

  const restore = async () => {
    setBusy('restore'); setNotice(null);
    const result = await subscriptionApi.restore();
    setBusy(null);
    if (result.status === 'unavailable') {
      setNotice(result.reason === 'needsAuth' ? t('p4.needsAuth')
        : result.reason === 'offline' ? t('p4.offline')
        : t('paywall.restoreNotConfigured'));
      return;
    }
    setNotice(t('paywall.restored'));
    void load();
  };

  const currentPlanId = status?.status === 'ok' ? status.data.planId : plan;
  const allFeatures = Array.from(new Set(catalog.flatMap((p) => p.features)));

  return (
    <Screen title={t('paywall.title')} subtitle={t('paywall.subtitle')}>
      {notice ? <Card><Body>{notice}</Body></Card> : null}

      <Card>
        <CardTitle>{format(t('paywall.currentPlan'), {
          plan: catalog.find((p) => p.id === currentPlanId)?.name ?? currentPlanId,
        })}</CardTitle>
        {status === null ? <Muted>{t('common.loading')}</Muted>
        : status.status === 'unavailable' ? (
          <Muted>{status.reason === 'notConfigured' ? t('paywall.billingNotConfigured')
            : status.reason === 'needsAuth' ? t('p4.needsAuth') : t('p4.offline')}</Muted>
        ) : (
          <>
            <Muted>{format(t('paywall.status'), { status: status.data.status })}</Muted>
            {status.data.trialEndsAt ? (
              <Muted>{format(t('paywall.trialEnds'), { date: status.data.trialEndsAt.slice(0, 10) })}</Muted>
            ) : null}
            {status.data.renewsAt ? (
              <Muted>{format(t('paywall.renews'), { date: status.data.renewsAt.slice(0, 10) })}</Muted>
            ) : null}
            {status.data.expiresAt ? (
              <Muted>{format(t('paywall.expires'), { date: status.data.expiresAt.slice(0, 10) })}</Muted>
            ) : null}
          </>
        )}
      </Card>

      {catalog[0]?.source === 'local' ? <Muted>{t('paywall.catalogLocal')}</Muted> : null}
      <ChipRow value={interval} onChange={setIntervalChoice} options={[
        { id: 'monthly' as const, label: 'Monthly' },
        { id: 'yearly' as const, label: 'Yearly' },
      ]} />

      {catalog.map((item) => {
        const price = interval === 'monthly' ? item.priceMonthly : item.priceYearly;
        const isCurrent = item.id === currentPlanId;
        return (
          <Card key={item.id}>
            <Text style={[styles.planName, { color: theme.text }]}>
              {item.name}{isCurrent ? ` · ${t('paywall.currentPlan').split(':')[0]}` : ''}
            </Text>
            <Muted>{price
              ? format(interval === 'monthly' ? t('paywall.perMonth') : t('paywall.perYear'), { price })
              : item.id === 'free' ? t('common.free') : t('paywall.priceUnavailable')}</Muted>
            {item.trialDays ? (
              <Muted>{format(t('paywall.trialDays'), { days: item.trialDays })}</Muted>
            ) : null}
            {allFeatures.map((feature) => {
              const included = item.features.includes(feature);
              return (
                <Text key={feature} style={{ color: included ? theme.text : theme.textMuted, textAlign: 'auto' }}>
                  {included ? '✓' : '—'} {FEATURE_LABELS[feature] ?? feature}
                  {included ? '' : ` (${t('paywall.notIncluded')})`}
                </Text>
              );
            })}
            {item.id === 'premium' && !isCurrent ? (
              <Button label={busy === 'checkout' ? t('paywall.checkoutStarting') : t('paywall.upgrade')}
                loading={busy === 'checkout'} onPress={() => { void upgrade(); }} />
            ) : null}
          </Card>
        );
      })}

      <Button label={busy === 'restore' ? t('paywall.restoring') : t('paywall.restore')}
        variant="secondary" loading={busy === 'restore'} onPress={() => { void restore(); }} />
      <Muted>{t('paywall.manageNote')}</Muted>

      <SectionTitle>{t('paywall.transactions')}</SectionTitle>
      {transactions === null ? <StateView state="skeleton" />
      : transactions.status === 'unavailable' ? (
        <StateView state={transactions.reason === 'offline' ? 'offline' : 'error'}
          message={transactions.reason === 'notConfigured'
            ? t('paywall.billingNotConfigured') : t('p4.failed')}
          onRetry={() => { void load(); }} />
      ) : transactions.data.length === 0 ? (
        <StateView state="empty" message={t('paywall.noTransactions')} />
      ) : transactions.data.map((tx) => (
        <Card key={tx.id}>
          <View style={styles.row}>
            <Text style={[styles.flex, { color: theme.text, textAlign: 'auto' }]}>{tx.description}</Text>
            {tx.amount ? <Muted>{tx.amount}</Muted> : null}
          </View>
          <Muted>{[tx.status, tx.createdAt?.slice(0, 10)].filter(Boolean).join(' · ')}</Muted>
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  planName: { fontSize: typography.sizes.subtitle, fontWeight: '700', textAlign: 'auto' },
  row: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  flex: { flex: 1 },
});
