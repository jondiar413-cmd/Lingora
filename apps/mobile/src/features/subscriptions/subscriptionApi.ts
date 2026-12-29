import { PLANS, type PlanId } from '@lingora/shared';
import { api, unwrapList } from '../../lib/api';
import { asRecord, bool, num, str, tryApi, unwrapData, type ApiResult } from '../../lib/apiResult';

/**
 * Subscription endpoints (REST /api/v1):
 *   GET  /subscriptions/plans         GET  /subscriptions/me
 *   POST /subscriptions/checkout {planId, interval} -> {checkoutUrl?}
 *   POST /subscriptions/restore       GET  /subscriptions/transactions
 *
 * Honesty rules: no price is ever invented (server/store supplies it),
 * a 404/503 checkout/restore means billing is not configured — the UI
 * says so and the plan does NOT change. No fake purchases, ever.
 */
export interface PlanCatalogItem {
  id: string; name: string; features: string[];
  priceMonthly?: string; priceYearly?: string; trialDays?: number;
  source: 'server' | 'local';
}
export interface SubscriptionStatus {
  planId: string; status: string; // free|trialing|active|past_due|canceled|expired|unknown
  trialEndsAt?: string; renewsAt?: string; expiresAt?: string;
  source: 'server' | 'local';
}
export interface Transaction {
  id: string; description: string; amount?: string; status?: string; createdAt?: string;
}

export function localCatalog(): PlanCatalogItem[] {
  return PLANS.map((p) => ({ id: p.id, name: p.name, features: p.features, source: 'local' as const }));
}

function priceText(value: unknown): string | undefined {
  if (typeof value === 'string' && value) return value;
  const r = asRecord(value);
  if (r) {
    const amount = num(r.amount, r.value);
    const currency = str(r.currency) ?? '';
    if (amount !== undefined) return `${currency} ${amount}`.trim();
  }
  if (typeof value === 'number') return String(value);
  return undefined;
}

export function normalizePlans(payload: unknown): PlanCatalogItem[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.plans) ? root.plans : unwrapList<unknown>(payload);
  const out: PlanCatalogItem[] = [];
  for (const item of list) {
    const r = asRecord(item);
    const id = r ? str(r.id, r.planId) : undefined;
    if (!r || !id) continue;
    const local = PLANS.find((p) => p.id === id);
    out.push({
      id,
      name: str(r.name) ?? local?.name ?? id,
      features: Array.isArray(r.features)
        ? r.features.filter((f): f is string => typeof f === 'string')
        : local?.features ?? [],
      priceMonthly: priceText(r.priceMonthly ?? r.monthlyPrice ?? r.price),
      priceYearly: priceText(r.priceYearly ?? r.yearlyPrice),
      trialDays: num(r.trialDays, r.trialPeriodDays),
      source: 'server',
    });
  }
  return out;
}

export function normalizeStatus(payload: unknown, fallbackPlan: PlanId): SubscriptionStatus {
  const data = unwrapData(payload) ?? {};
  const sub = asRecord(data.subscription) ?? data;
  return {
    planId: str(sub.planId, sub.plan) ?? fallbackPlan,
    status: str(sub.status, sub.state) ?? 'unknown',
    trialEndsAt: str(sub.trialEndsAt, sub.trialEnd),
    renewsAt: str(sub.renewsAt, sub.currentPeriodEnd, sub.renewalDate),
    expiresAt: str(sub.expiresAt, sub.expiryDate),
    source: 'server',
  };
}

export function normalizeTransactions(payload: unknown): Transaction[] {
  const root = asRecord(payload);
  const list = root && Array.isArray(root.transactions) ? root.transactions
    : unwrapList<unknown>(payload);
  const out: Transaction[] = [];
  for (const item of list) {
    const r = asRecord(item);
    const id = r ? str(r.id, r.transactionId) : undefined;
    if (!r || !id) continue;
    out.push({
      id,
      description: str(r.description, r.planId, r.plan) ?? 'Subscription',
      amount: priceText(r.amount ?? r.price),
      status: str(r.status),
      createdAt: str(r.createdAt, r.date),
    });
  }
  return out;
}

export interface CheckoutOutcome { checkoutUrl: string | null; message?: string }

export const subscriptionApi = {
  plans: (): Promise<ApiResult<PlanCatalogItem[]>> =>
    tryApi(async () => normalizePlans(await api.get<unknown>('/subscriptions/plans'))),
  me: (fallbackPlan: PlanId): Promise<ApiResult<SubscriptionStatus>> =>
    tryApi(async () => normalizeStatus(await api.get<unknown>('/subscriptions/me'), fallbackPlan)),
  checkout: (planId: string, interval: 'monthly' | 'yearly'): Promise<ApiResult<CheckoutOutcome>> =>
    tryApi(async () => {
      const data = unwrapData(
        await api.post<unknown>('/subscriptions/checkout', { planId, interval })) ?? {};
      const url = str(data.checkoutUrl, data.url);
      return {
        // Only ever hand an https URL to the system browser.
        checkoutUrl: url && url.startsWith('https://') ? url : null,
        message: str(data.message),
      };
    }),
  restore: (): Promise<ApiResult<{ restored: boolean; planId?: string }>> =>
    tryApi(async () => {
      const data = unwrapData(await api.post<unknown>('/subscriptions/restore')) ?? {};
      const sub = asRecord(data.subscription) ?? data;
      return {
        restored: bool(data.restored) ?? true,
        planId: str(sub.planId, sub.plan),
      };
    }),
  transactions: (): Promise<ApiResult<Transaction[]>> =>
    tryApi(async () => normalizeTransactions(await api.get<unknown>('/subscriptions/transactions'))),
};
